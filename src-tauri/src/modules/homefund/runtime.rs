//! Wires HomeFund's live side into the app: the Realtime subscription to the Inbox, the budget and due-payment
//! checks, the subscriptions about to renew, the notification buttons and the Gmail reader (RF-12, RF-14, RF-15,
//! RF-36, RF-46).

use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{App, AppHandle, Emitter, Listener, Manager};
use uuid::Uuid;

use super::alerts;
use super::gmail::{self, Progress};
use super::inbox::{self, Choice, Delivery};
use super::{HomeFundConnector, ID, subscriptions};
use crate::adapters::google::Gmail;
use crate::adapters::homefund_email::EmailWebhook;
use crate::adapters::session::Session;
use crate::adapters::store::SqlCipherStore;
use crate::adapters::supabase::realtime::{self, Frame};
use crate::adapters::windows::toast::NOTIFICATION_ACTION;
use crate::commands::modules::Registry;
use crate::core::background::{BackgroundJobs, Job};
use crate::core::notices::Notices;
use crate::core::outbox::Outbox;
use crate::i18n::text;
use crate::ports::mail::Mailbox;
use crate::ports::{ModuleConnector, Notification, Notifier, PortError, SecretStore};
use crate::settings;

/// The Inbox may have changed: a new delivery (its `Delivery`) or a reconnect (`null`, something may be missed).
pub const INBOX_CHANGED: &str = "inbox-changed";
/// Edit pressed on a notification: the main window opens that delivery's card (`{ id }`).
pub const INBOX_EDIT: &str = "inbox-edit";

/// HomeFund derives budgets and due dates on every read; a quarter of an hour is soon enough for either.
const ALERTS_EVERY: Duration = Duration::from_secs(15 * 60);

/// Runs after `modules::connect` and the notifier.
pub fn setup(app: &App) {
    let secrets = app.state::<Arc<dyn SecretStore>>().inner().clone();
    app.manage(Gmail::new(secrets));
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move { watch_gmail(&handle).await });
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let session = handle.state::<Session>();
        realtime::listen(&session.supabase, &inbox::SUBSCRIPTION, |frame| {
            arrived(&handle, frame)
        })
        .await
    });
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move { watch_alerts(&handle).await });
    let handle = app.handle().clone();
    app.listen(NOTIFICATION_ACTION, move |event| {
        let Some(choice) = serde_json::from_str::<String>(event.payload())
            .ok()
            .and_then(|action| Choice::parse(&action))
        else {
            return;
        };
        let handle = handle.clone();
        tauri::async_runtime::spawn(async move { chosen(&handle, choice).await });
    });
}

/// Inserts this close together make one notification: a Gmail sync can bring a dozen receipts at once.
const BURST: Duration = Duration::from_secs(10);
/// The first notification of the burst being gathered, and how many came in it.
static GATHERED: Mutex<Option<(Notification, usize)>> = Mutex::new(None);

/// The first insert waits `BURST` for others; alone, it keeps its buttons, else one notification counts them.
fn gather(app: &AppHandle, notification: Notification) {
    let mut gathered = GATHERED.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some((_, count)) = gathered.as_mut() {
        *count += 1;
        return;
    }
    *gathered = Some((notification, 1));
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(BURST).await;
        let taken = GATHERED
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take();
        match taken {
            Some((notification, 1)) => notify(&app, "homefund.inbox", 1, notification),
            Some((_, count)) => notify(
                &app,
                "homefund.inbox",
                count,
                Notification {
                    kind: "homefund.inbox".into(),
                    title: text("inbox.toast.title"),
                    body: text("inbox.toast.many").replace("{{count}}", &count.to_string()),
                    actions: Vec::new(),
                },
            ),
            None => {}
        }
    });
}

fn arrived(app: &AppHandle, frame: Frame) {
    let delivery = match frame {
        Frame::Inserted(record) => Delivery::from_record(&record),
        _ => None,
    };
    // An emit fails only while the app closes: nothing is left to tell.
    let _ = app.emit(INBOX_CHANGED, &delivery);
    if let Some(delivery) = delivery {
        gather(app, delivery.notification());
    }
}

async fn chosen(app: &AppHandle, choice: Choice) {
    let command = match choice {
        Choice::Accept(id) => inbox::accept(id),
        Choice::Reject(id) => inbox::reject(id),
        Choice::Edit(id) => return edit(app, id),
    };
    let result = app.state::<Arc<Outbox>>().confirm(&command).await;
    // An emit fails only while the app closes: nothing is left to tell.
    let _ = app.emit(INBOX_CHANGED, ());
    // Nothing retries it in the background (RF-39): the toast sends the person to the Inbox, which has Retry.
    // Refused is usually a field the message didn't give, edited there.
    let body = match result {
        Ok(()) => return,
        Err(PortError::Unavailable(e)) => {
            log::info!("inbox {}: {e}", command.action);
            "inbox.toast.unavailable"
        }
        Err(e) => {
            log::warn!("inbox {}: {e}", command.action);
            "inbox.toast.failed"
        }
    };
    notify(
        app,
        "homefund.inbox_failed",
        1,
        Notification {
            kind: "homefund.inbox_failed".into(),
            title: text("inbox.toast.failedTitle"),
            body: text(body),
            actions: Vec::new(),
        },
    );
}

fn edit(app: &AppHandle, id: Uuid) {
    crate::main_window::open_inbox_edit(app, &id.to_string(), || {
        // An emit fails only while the app closes: nothing is left to tell.
        let _ = app.emit(INBOX_EDIT, serde_json::json!({ "id": id }));
    });
}

async fn watch_alerts(app: &AppHandle) {
    log::info!("homefund: alerts watch started");
    loop {
        if enabled(app)
            && let Err(e) = check_alerts(app).await
        {
            log::debug!("homefund alerts: {e}");
        }
        tokio::time::sleep(ALERTS_EVERY).await;
    }
}

async fn check_alerts(app: &AppHandle) -> Result<(), PortError> {
    let Some(notices) = app.try_state::<Notices>() else {
        return Ok(());
    };
    let homefund = app.state::<Arc<HomeFundConnector>>();
    let budgets = homefund
        .query("list_budgets", serde_json::json!({}))
        .await?;
    let payments = homefund
        .query(
            "list_planned_payments",
            serde_json::json!({ "status": "pending" }),
        )
        .await?;
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    alerts::budgets(&notices, &budgets);
    alerts::payments(&notices, &payments, &today);
    // Its own result: a HomeFund without `list_subscriptions` yet still gets the budget and payment checks.
    let store = app.state::<Arc<SqlCipherStore>>();
    let spanish = crate::i18n::language() == "es";
    let told = subscriptions::check(
        homefund.inner().as_ref(),
        &notices,
        store.inner().as_ref(),
        &today,
        spanish,
    )
    .await;
    match told {
        Ok(0) => {}
        Ok(_) => {
            // An emit fails only while the app closes: nothing is left to tell.
            let _ = app.emit(INBOX_CHANGED, ());
        }
        Err(e) => log::debug!("homefund subscriptions: {e}"),
    }
    Ok(())
}

/// A background job (RF-39): it retries by itself every round, and "Retry now" in the Sync view wakes it.
async fn watch_gmail(app: &AppHandle) {
    let jobs = app.state::<BackgroundJobs>();
    log::info!("gmail: receipts watch started");
    loop {
        // Held for the whole try; paused during a test run, whose Inbox is a fake one.
        let gate = jobs.gate().await;
        // RF-64: no mail is read before the privacy policy is accepted.
        if enabled(app) && settings::consented(app) && !*gate {
            let result = read_gmail(app).await;
            match &result {
                Ok(0) => {}
                Ok(sent) => log::info!("gmail: {sent} messages sent to the Inbox"),
                Err(PortError::Unavailable(e)) => log::info!("gmail: waits: {e}"),
                Err(e) => log::warn!("gmail: {e}"),
            }
            jobs.attempted_with(Job::Gmail, result.as_ref().err(), Some(gmail::EVERY));
        }
        drop(gate);
        jobs.wait(Job::Gmail, gmail::EVERY).await;
    }
}

async fn read_gmail(app: &AppHandle) -> Result<usize, PortError> {
    let gmail = app.state::<Gmail>();
    let addresses = gmail.addresses()?;
    if addresses.is_empty() {
        return Ok(0);
    }
    let session = app.state::<Session>();
    let inbox = EmailWebhook::new(&session.mcp.app_url(ID)?, session.supabase.clone());
    let path = gmail_progress(app)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let mut progress =
        Progress::load(&path, addresses.first().map(String::as_str)).unwrap_or_default();
    let boxes: Vec<_> = addresses.iter().map(|a| gmail.mailbox(a)).collect();
    let mailboxes: Vec<(&str, &dyn Mailbox)> = addresses
        .iter()
        .zip(&boxes)
        .map(|(a, b)| (a.as_str(), b as &dyn Mailbox))
        .collect();
    let result = gmail::forward_all(&mailboxes, &inbox, &mut progress, now).await;
    progress
        .save(&path)
        .map_err(|e| PortError::Failed(e.to_string()))?;
    result
}

/// What the reader already sent and where each account is; an account removed is dropped from it on the next round.
pub fn gmail_progress(app: &AppHandle) -> Result<PathBuf, PortError> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| PortError::Failed(e.to_string()))?;
    std::fs::create_dir_all(&dir).map_err(|e| PortError::Failed(e.to_string()))?;
    Ok(dir.join("gmail.json"))
}

/// Through the `Notifier`, so T18 can hold them during a meeting (RF-37); nothing while HomeFund is off.
/// One info line per notification (`kind`, `count` items in it), so a tester can count them in nexus.log.
fn notify(app: &AppHandle, kind: &str, count: usize, notification: Notification) {
    let Some(notifier) = app.try_state::<Arc<dyn Notifier>>() else {
        return;
    };
    if !enabled(app) {
        return;
    }
    match notifier.notify(notification) {
        Ok(()) => log::info!("notification shown: {kind} (count {count})"),
        Err(e) => log::warn!("notification {kind} not shown: {e}"),
    }
}

fn enabled(app: &AppHandle) -> bool {
    app.state::<Registry>()
        .read()
        .unwrap()
        .enabled_module(ID)
        .is_ok()
}
