//! RF-26: a global shortcut reads what is selected in the app in front and opens the bar with it for WordBook.

use std::sync::RwLock;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{App, AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

use super::{ID, lookup};
use crate::bar;
use crate::core::registry::ModuleRegistry;
use crate::ports::PortError;
use crate::ports::selection::{Selection, SelectionReader};

/// Makes the system's selection reader (RNF-15), on the thread that reads: a COM-based one belongs to it.
pub type NewReader = fn() -> Result<Box<dyn SelectionReader>, PortError>;

/// W for word; clear of the bar's Ctrl+Alt+Space and dictation's Ctrl+Space. Settings (T12) will make it editable.
pub const DEFAULT_SHORTCUT: &str = "Ctrl+Alt+W";

/// One read at a time: a second press while the first copies would copy twice.
static READING: AtomicBool = AtomicBool::new(false);

pub fn setup(app: &App, new_reader: NewReader) {
    if let Err(e) = app.global_shortcut().on_shortcut(
        DEFAULT_SHORTCUT,
        move |app: &AppHandle, shortcut: &Shortcut, event: ShortcutEvent| {
            on_shortcut(app, shortcut, event, new_reader)
        },
    ) {
        // Not fatal: words can still be typed in the bar.
        log::warn!("WordBook shortcut not registered: {DEFAULT_SHORTCUT}: {e}");
    }
}

fn on_shortcut(app: &AppHandle, _: &Shortcut, event: ShortcutEvent, new_reader: NewReader) {
    if event.state != ShortcutState::Pressed
        || !enabled(app)
        || READING.swap(true, Ordering::SeqCst)
    {
        return;
    }
    let app = app.clone();
    // Off the event loop: UI Automation and the copy can take a moment, and the bar must not take the focus
    // before the selection is read.
    std::thread::spawn(move || {
        let phrase = read(new_reader).as_ref().and_then(lookup::phrase);
        READING.store(false, Ordering::SeqCst);
        match phrase {
            Some(phrase) => bar::ask(&app, &phrase, Some(ID)),
            None => bar::show(&app),
        }
    });
}

/// The person turned WordBook off: nothing is read.
fn enabled(app: &AppHandle) -> bool {
    app.state::<RwLock<ModuleRegistry>>()
        .read()
        .unwrap()
        .enabled_module(ID)
        .is_ok()
}

fn read(new_reader: NewReader) -> Option<Selection> {
    match new_reader().and_then(|reader| reader.read()) {
        Ok(selection) => selection,
        Err(e) => {
            log::warn!("selection not read: {e}");
            None
        }
    }
}
