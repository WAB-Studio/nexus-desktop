//! Ctrl+Space and the focus of the fields that dictate (the bar, Home's ask field) during dictation (RF-06, RF-56).

use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

use super::{Dictation, Phase};
use crate::bar;

const SHORTCUT: &str = "Ctrl+Space";
/// RF-56: a window that takes the focus this soon after "Hey Nexus" opened the bar (a fullscreen game taking it
/// back) has it taken back once.
const REFOCUS_WITHIN: Duration = Duration::from_secs(2);

/// Ctrl+Space belongs to other apps too (editors, input methods): it is taken only while a field that dictates (the
/// bar, Home's ask field in window `label`) has the focus, and through a session that a blur leaves running.
pub(super) fn listen(app: &AppHandle, label: &'static str, focused: bool) {
    let dictation = app.state::<Dictation>();
    let focused = {
        let mut field = dictation.field.lock().unwrap();
        if focused {
            *field = Some(label);
        } else if *field == Some(label) {
            *field = None;
        }
        field.is_some()
    };
    let shortcut: Shortcut = SHORTCUT.parse().expect("valid accelerator");
    let shortcuts = app.global_shortcut();
    let result = if focused && !shortcuts.is_registered(shortcut) {
        shortcuts.on_shortcut(shortcut, on_shortcut)
    } else if !focused && !keep_through_blur(app) && shortcuts.is_registered(shortcut) {
        // Off the UI thread: the bar can't hide meanwhile.
        let app = app.clone();
        thread::spawn(move || super::cancel(&app));
        shortcuts.unregister(shortcut)
    } else {
        Ok(())
    };
    if let Err(e) = result {
        log::warn!("dictation shortcut: {e}");
    }
}

/// A blur never ends a session: another window (a game, a notification) taking the focus is not the person
/// cancelling. Right after "Hey Nexus" the bar takes the focus back once.
fn keep_through_blur(app: &AppHandle) -> bool {
    let dictation = app.state::<Dictation>();
    let mut phase = dictation.phase.lock().unwrap();
    let refocus = match &mut *phase {
        Phase::Recording(session) => {
            let refocus = session.hands_free
                && !session.refocused
                && session.started.elapsed() < REFOCUS_WITHIN;
            session.refocused |= refocus;
            refocus
        }
        Phase::Transcribing(_) => false,
        Phase::Idle | Phase::Downloading(_) => return false,
    };
    drop(phase);
    log::info!("dictation: kept through a blur");
    let bar = app.get_webview_window(bar::LABEL);
    if refocus && let Some(bar) = bar.filter(|bar| bar.is_visible().unwrap_or(false)) {
        log::info!("bar: takes the focus back");
        if let Err(e) = bar.set_focus() {
            log::warn!("bar: focus not taken back: {e}");
        }
    }
    true
}

/// A session kept Ctrl+Space through a blur: once it is over, it goes back to other apps unless a field that
/// dictates has the focus again.
pub(super) fn back_if_unfocused(app: &AppHandle) {
    let focused = app.state::<Dictation>().field.lock().unwrap().is_some();
    let shortcut: Shortcut = SHORTCUT.parse().expect("valid accelerator");
    let shortcuts = app.global_shortcut();
    if !focused
        && shortcuts.is_registered(shortcut)
        && let Err(e) = shortcuts.unregister(shortcut)
    {
        log::warn!("dictation shortcut: {e}");
    }
}

fn on_shortcut(app: &AppHandle, _: &Shortcut, event: ShortcutEvent) {
    match event.state {
        ShortcutState::Pressed => super::start(app, false),
        ShortcutState::Released => super::release(app),
    }
}
