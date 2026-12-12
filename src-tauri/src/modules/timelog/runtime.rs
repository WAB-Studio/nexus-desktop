//! Wires TimeLog into the app: the tracker runs only while the module is on, the daily summary goes up on
//! schedule (RF-23), and the tray shows both (RF-24).

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use chrono::{DateTime, Local};
use reqwest::Client;
use tauri::menu::MenuItem;
use tauri::{App, AppHandle, Listener, Manager, Wry};

use super::ID;
use super::rules::Exclusions;
use super::service::TrackerService;
use super::tracker::Sources;
use super::upload::{self, INTERVAL, RETRY};
use crate::adapters::browser_history::FileHistory;
use crate::adapters::session::Session;
use crate::adapters::store::SqlCipherStore;
use crate::adapters::timelog_ingest;
use crate::adapters::windows::address_bar::UiaAddressBar;
use crate::adapters::windows::foreground::Win32Foreground;
use crate::commands::modules::{MODULES_CHANGED, Registry};
use crate::core::background::{BackgroundJobs, Job};
use crate::i18n::text;
use crate::ports::PortError;
use crate::ports::activity::ActivityStore;
use crate::settings;

/// TimeLog's lines in the tray menu.
struct TrayLines {
    tracking: MenuItem<Wry>,
    upload: MenuItem<Wry>,
}

/// Needs the store (`commands::outbox::setup`) and the tray. The person's exclusion list is
/// `rules/timelog/exclude.txt` in the app's config folder, read again on every start and upload.
pub fn setup(app: &App) -> tauri::Result<()> {
    let rules = app
        .path()
        .app_config_dir()?
        .join("rules/timelog/exclude.txt");
    let store: Arc<dyn ActivityStore> = app.state::<Arc<SqlCipherStore>>().inner().clone();
    let exclusions = rules.clone();
    app.manage(TrackerService::new(
        Arc::new(|| {
            Ok(Sources {
                watcher: Box::new(Win32Foreground),
                bar: Box::new(UiaAddressBar::new()?),
                history: Box::new(FileHistory::discover()),
            })
        }),
        Arc::new(move || Exclusions::load(&exclusions)),
        store.clone(),
    ));

    let lines = TrayLines {
        tracking: MenuItem::new(app, "", false, None::<&str>)?,
        upload: MenuItem::new(app, "", false, None::<&str>)?,
    };
    crate::tray::add_status_lines(app.handle(), &[&lines.tracking, &lines.upload]);
    app.manage(lines);

    let handle = app.handle().clone();
    follow_switch(&handle);
    app.listen(MODULES_CHANGED, move |_| follow_switch(&handle));
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(uploads(handle, store, rules));
    Ok(())
}

/// The privacy policy is accepted (RF-64) and the TimeLog module is on: the only time its events are recorded or read
/// (RNF-09).
pub fn enabled(app: &AppHandle) -> bool {
    let registry = app.state::<Registry>();
    settings::consented(app) && registry.read().unwrap().enabled_module(ID).is_ok()
}

/// Starts or stops the tracker as `enabled` says.
pub fn follow_switch(app: &AppHandle) {
    let service = app.state::<TrackerService>();
    if enabled(app) {
        service.start();
    } else {
        service.stop();
    }
    show_status(app);
}

/// Like the uploader: right away, then every hour while it works and every five minutes while it doesn't. A
/// background job (RF-39): "Retry now" in the Sync view wakes it.
async fn uploads(app: AppHandle, store: Arc<dyn ActivityStore>, rules: PathBuf) {
    let http = Client::new();
    let device = gethostname::gethostname().to_string_lossy().into_owned();
    let jobs = app.state::<BackgroundJobs>();
    log::info!("TimeLog: upload loop started");
    loop {
        // Held for the whole try; paused during a test run, whose TimeLog is a fake one.
        let gate = jobs.gate().await;
        let wait = if enabled(&app) && !*gate {
            match upload_now(&app, &http, store.as_ref(), &rules, &device).await {
                Ok(days) => {
                    let s = if days == 1 { "" } else { "s" };
                    log::info!("TimeLog: uploaded {days} day{s}");
                    jobs.sent(Job::Timelog, days, Some(INTERVAL));
                    INTERVAL
                }
                Err(error) => {
                    log::warn!("TimeLog upload failed, trying again in 5 min: {error}");
                    jobs.attempted_with(Job::Timelog, Some(&error), Some(RETRY));
                    RETRY
                }
            }
        } else {
            RETRY
        };
        drop(gate);
        show_status(&app);
        jobs.wait(Job::Timelog, wait).await;
    }
}

async fn upload_now(
    app: &AppHandle,
    http: &Client,
    store: &dyn ActivityStore,
    rules: &Path,
    device: &str,
) -> Result<usize, PortError> {
    // The session is set up after TimeLog: the first try may come before it.
    let session = app
        .try_state::<Session>()
        .ok_or_else(|| PortError::Unavailable("no session yet".into()))?
        .inner();
    let skip = Exclusions::load(rules);
    let replaced_until = app
        .path()
        .app_data_dir()
        .ok()
        .and_then(|dir| upload::replaced_until(&dir.join("migration.log")));
    upload::upload(
        store,
        &skip,
        device,
        SystemTime::now(),
        replaced_until,
        |body| async move { timelog_ingest::send(session, http, &body).await.map(drop) },
    )
    .await
}

fn show_status(app: &AppHandle) {
    let tracking = if app.state::<TrackerService>().running() {
        text("timelog.tray.tracking")
    } else {
        text("timelog.tray.paused")
    };
    let store = app.state::<Arc<SqlCipherStore>>();
    let upload = match store.last_upload() {
        Ok(Some(at)) => text("timelog.tray.last_upload").replace("{{time}}", &clock(at)),
        _ => text("timelog.tray.no_upload"),
    };
    let lines = app.state::<TrayLines>();
    for (line, value) in [(&lines.tracking, tracking), (&lines.upload, upload)] {
        if let Err(error) = line.set_text(value) {
            log::warn!("TimeLog tray: {error}");
        }
    }
}

/// The time alone today, the date too before.
fn clock(at: SystemTime) -> String {
    let at = DateTime::<Local>::from(at);
    let format = if at.date_naive() == Local::now().date_naive() {
        "%H:%M"
    } else {
        "%Y-%m-%d %H:%M"
    };
    at.format(format).to_string()
}
