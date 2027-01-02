//! studyAid's wiring: when there is a server to talk to, and what stops when there no longer is, or when its page goes.

use std::sync::Arc;

use serde_json::json;
use tauri::{App, AppHandle, Emitter, Listener, Manager};
use tokio::sync::watch;

use super::draw::Drawings;
use super::flows::{self, Flows};
use super::news::{Heard, Link, News};
use super::streams::Streams;
use super::voice::{self, Voice};
use super::{ID, ahead, goals, rest, saves, study_time, time, work};
use crate::adapters::session::Session;
use crate::adapters::store::SqlCipherStore;
use crate::adapters::studyaid::{ApiRequest, Backend, StudyAidError, Verb};
use crate::commands::modules::{MODULES_CHANGED, Registry};
use crate::main_window::LABEL;
use crate::ports::activity::ActivityStore;
use crate::testing::LEAVING;

/// To the window, a `Link`, when it changes.
const LINK: &str = "studyaid-link";
/// To the window, `{ event, data }`, as the server said it.
const NEWS: &str = "studyaid-news";
/// To the window, until when the student's Claude plan is at its limit (ms), or null, when it changes.
const LIMIT: &str = "studyaid-usage-limit";
/// More pending agent work (`app/shared/news.ts`).
const AGENT_WORK: &str = "agent_work";

/// The address of the server while the module may talk to it: turned on, the terms accepted (RF-64) and signed in. In a
/// test run, the fakes'.
struct Ready(watch::Sender<Option<String>>);

/// Needs the session, the store and the background jobs.
pub fn setup(app: &App) {
    let session = app.state::<Session>();
    let (mcp, auth) = (session.mcp.clone(), session.supabase.clone());
    let mut tokens = auth.tokens();
    app.manage(Arc::new(Backend::new(mcp, auth)));
    app.manage(Arc::new(Streams::default()));
    app.manage(Arc::new(News::default()));
    app.manage(Drawings::default());
    flows::setup(app);
    rest::setup(app);
    app.manage(Ready(watch::Sender::new(None)));
    follow(app.handle());
    let handle = app.handle().clone();
    app.listen(MODULES_CHANGED, move |_| follow(&handle));
    let handle = app.handle().clone();
    app.listen(LEAVING, move |_| look(&handle, None));
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        while tokens.changed().await.is_ok() {
            // Not at each refresh: only what `follow` looks at counts.
            let out = tokens.borrow_and_update().is_none();
            follow(&handle);
            if out {
                signed_out(&handle);
            }
        }
    });
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let news = handle.state::<Arc<News>>().inner().clone();
        let backend = handle.state::<Arc<Backend>>().inner().clone();
        let on = |heard| tell(&handle, heard);
        news.listen(&backend, watch(&handle), on).await;
    });
    let handle = app.handle().clone();
    let mut limit = app.state::<Arc<Flows>>().limit.subscribe();
    tauri::async_runtime::spawn(async move {
        while limit.changed().await.is_ok() {
            let until = limit.borrow_and_update().map(|at| at.timestamp_millis());
            if let Err(e) = handle.emit_to(LABEL, LIMIT, until) {
                log::warn!("studyAid's usage limit not sent to the window: {e}");
            }
        }
    });
    saves::setup(app);
    time::setup(app);
    work::setup(app);
}

/// Called when anything `server` looks at may have changed: the switch, the terms, the sign-in, a test run.
pub fn follow(app: &AppHandle) {
    look(app, server(app));
}

fn look(app: &AppHandle, now: Option<String>) {
    let Some(ready) = app.try_state::<Ready>() else {
        return;
    };
    let changed = ready.0.send_if_modified(|was| {
        let changed = *was != now;
        *was = now;
        changed
    });
    if changed {
        // All of it was with the server before.
        page_gone(app);
        flows::stop_all(app);
        rest::take(app, None);
        voice::stop_fetching(app);
    }
}

fn server(app: &AppHandle) -> Option<String> {
    let session = app.state::<Session>();
    let on = crate::settings::consented(app)
        && (app.state::<Registry>().read().unwrap())
            .enabled_module(ID)
            .is_ok();
    let signed_in =
        session.mcp.fake_key().is_some() || session.supabase.tokens().borrow().is_some();
    // A build without its address: empty, so the link says it failed instead of trying for ever in silence.
    (on && signed_in).then(|| session.mcp.app_url(ID).unwrap_or_default())
}

/// Whether there is a server to talk to now.
pub fn ready(app: &AppHandle) -> bool {
    (app.try_state::<Ready>()).is_some_and(|ready| ready.0.borrow().is_some())
}

/// Its changes, for what runs only while there is one.
pub fn watch(app: &AppHandle) -> watch::Receiver<Option<String>> {
    app.state::<Ready>().0.subscribe()
}

fn tell(app: &AppHandle, heard: Heard) {
    let sent = match &heard {
        Heard::Link(link) => app.emit_to(LABEL, LINK, link),
        Heard::News(news) => {
            let news = json!({ "event": news.event, "data": news.data });
            app.emit_to(LABEL, NEWS, news)
        }
    };
    if let Err(e) = sent {
        log::warn!("studyAid's news not sent to the window: {e}");
    }
    match heard {
        Heard::Link(Link::Up { .. }) => {
            saves::back(app);
            work::wake(app);
        }
        Heard::News(news) if news.event == AGENT_WORK => work::wake(app),
        Heard::News(news) => ahead::heard(app, &news),
        Heard::Link(_) => {}
    }
}

/// What the page follows or records goes with it: it closed, or loads again. The flows go on.
pub fn page_gone(app: &AppHandle) {
    flows::page_gone(app);
    if let Some(streams) = app.try_state::<Arc<Streams>>() {
        streams.stop_all();
    }
    if let Some(voice) = app.try_state::<Voice>() {
        voice.listening.cancel();
    }
    time::page_gone(app);
}

pub fn window_closed(app: &AppHandle) {
    page_gone(app);
    // Nobody listens now: the graphics card is for others.
    voice::with_qwen(app, |qwen| qwen.rest());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        // What this sitting did, so TimeLog has it and the reminder doesn't count it as missing.
        study_time::sync(&app).await;
        goals::refresh(&app).await;
    });
}

/// Deletes all the student has in studyAid: on the server, then here, where what waited to be sent goes too. The server
/// ends the news, and with them the link.
pub async fn delete_data(app: &AppHandle, confirm: String) -> Result<(), StudyAidError> {
    let account = saves::account(app).ok_or(StudyAidError::SignInRequired)?;
    let backend = app.state::<Arc<Backend>>().inner().clone();
    let request = ApiRequest {
        method: Verb::Post,
        path: "/api/account/delete".into(),
        body: Some(json!({ "confirm": confirm })),
    };
    backend.send(&request).await?.accepted()?;
    page_gone(app);
    flows::stop_all(app);
    rest::take(app, None);
    // It is deleted: what fails here is no reason to say that it is not.
    if let Err(e) = saves::forget(app, &account) {
        log::error!("studyAid's unsent work not forgotten: {e}");
    }
    if let Err(e) = app.state::<Arc<SqlCipherStore>>().forget_views() {
        log::error!("the kept views not forgotten: {e}");
    }
    signed_out(app);
    Ok(())
}

/// What was read, heard and said of this account goes with it.
fn signed_out(app: &AppHandle) {
    let store = app.state::<Arc<SqlCipherStore>>();
    if let Err(e) = store.forget_study_goals() {
        log::warn!("studyAid goals not forgotten: {e}");
    }
    voice::signed_out(app);
    saves::signed_out(app);
}
