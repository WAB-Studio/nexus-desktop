//! What a quit waits for.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Manager};

use crate::core::outbox::Outbox;
use crate::modules::studyaid::saves;

const WAIT: Duration = Duration::from_secs(10);

/// Whether the quit was held. RF-09: while a confirmed phrase is being sent it waits for the app's answer, so it is
/// recorded as sent or failed instead of left for the next start to mark failed; RF-34: and for studyAid's files to be
/// saved. At most `WAIT`, once: past it Nexus quits anyway, the next start marks the send failed and sends the files.
/// An update's restart can't be held: Tauri ignores `prevent_exit` then.
pub fn held(app: &AppHandle, code: Option<i32>) -> bool {
    static WAITED: AtomicBool = AtomicBool::new(false);
    let Some(outbox) = app.try_state::<Arc<Outbox>>() else {
        return false;
    };
    let unsaved = saves::unsaved(app).is_ok_and(|files| !files.is_empty());
    if code == Some(tauri::RESTART_EXIT_CODE)
        || !(outbox.sending() || unsaved)
        || WAITED.swap(true, Ordering::SeqCst)
    {
        return false;
    }
    let (app, outbox) = (app.clone(), outbox.inner().clone());
    tauri::async_runtime::spawn(async move {
        let done = async { tokio::join!(outbox.idle(), saves::flush(&app, None)) };
        let _ = tokio::time::timeout(WAIT, done).await;
        app.exit(code.unwrap_or(0));
    });
    true
}
