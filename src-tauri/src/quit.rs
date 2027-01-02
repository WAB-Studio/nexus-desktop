//! What a quit asks and waits for.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::core::outbox::Outbox;
use crate::i18n::text;
use crate::modules::studyaid::saves;
use crate::modules::studyaid::worker::{self, Cut};

const WAIT: Duration = Duration::from_secs(10);

/// Whether the quit was held. RF-34: while a submission or a close runs it asks first. RF-09: while a confirmed phrase is
/// being sent it waits for the app's answer, so it is recorded as sent or failed instead of left for the next start to
/// mark failed; RF-34: and for studyAid's files to be saved. At most `WAIT`, once: past it Nexus quits anyway, the next
/// start marks the send failed and sends the files. An update's restart can't be held: Tauri ignores `prevent_exit`
/// then.
pub fn held(app: &AppHandle, code: Option<i32>) -> bool {
    static WAITED: AtomicBool = AtomicBool::new(false);
    if code == Some(tauri::RESTART_EXIT_CODE) {
        return false;
    }
    if asks(app, code) {
        return true;
    }
    let Some(outbox) = app.try_state::<Arc<Outbox>>() else {
        return false;
    };
    let unsaved = saves::unsaved(app).is_ok_and(|files| !files.is_empty());
    if !(outbox.sending() || unsaved) || WAITED.swap(true, Ordering::SeqCst) {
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

/// Asks whether to quit all the same when studyAid would lose something: the answer quits again, or stays.
fn asks(app: &AppHandle, code: Option<i32>) -> bool {
    static ASKING: AtomicBool = AtomicBool::new(false);
    static AGREED: AtomicBool = AtomicBool::new(false);
    if AGREED.load(Ordering::SeqCst) {
        return false;
    }
    let Some(cut) = worker::cut_by_quitting(&worker::under_way(app)) else {
        return false;
    };
    // One question at a time.
    if ASKING.swap(true, Ordering::SeqCst) {
        return true;
    }
    let message = match cut {
        Cut::Submission => "studyaid.quit.submission",
        Cut::Close => "studyaid.quit.close",
    };
    let buttons = MessageDialogButtons::OkCancelCustom(
        text("studyaid.quit.leave"),
        text("studyaid.quit.stay"),
    );
    let handle = app.clone();
    (app.dialog().message(text(message)))
        .title(text("studyaid.quit.title"))
        .kind(MessageDialogKind::Warning)
        .buttons(buttons)
        .show(move |quits| {
            ASKING.store(false, Ordering::SeqCst);
            if quits {
                AGREED.store(true, Ordering::SeqCst);
                handle.exit(code.unwrap_or(0));
            }
        });
    true
}
