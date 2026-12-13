//! RF-72: the bar's Claude opens a view of Nexus's window (a section or an app) or a Nodex note, as the sidebar and
//! an answer's source links do.

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::{AppHandle, Manager};
use url::Url;

use crate::commands::modules::Registry;
use crate::core::module::ModuleView;
use crate::main_window::{self, WEB};
use crate::modules::nodex;
use crate::ports::PortError;

/// The native views, by their sidebar ids (`ui/window/entries.ts`).
const NATIVE: &[&str] = &["home", "inbox", "history", "sync", "settings"];
/// Nodex's page for one note.
const NOTE_PATH: &str = "notas/";

/// A page a website opens on instead of its start, when its webview is made (a note asked for before Nodex's view
/// was ever shown).
#[derive(Default)]
pub struct FirstPage(Mutex<HashMap<String, Url>>);

pub fn open(app: &AppHandle, view: &str, note: Option<&str>) -> Result<(), PortError> {
    let site = {
        let registry = app.state::<Registry>();
        let registry = registry.read().unwrap();
        match registry.enabled_module(view).map(|m| m.view.clone()) {
            _ if NATIVE.contains(&view) => None,
            Ok(ModuleView::Web { url }) => Url::parse(url).ok(),
            Ok(ModuleView::Native | ModuleView::Local) => None,
            Ok(ModuleView::None) | Err(_) => {
                return Err(PortError::Failed(format!(
                    "no view {view}, or its app is off"
                )));
            }
        }
    };
    if let Some(note) = note {
        let id = |c: char| c.is_ascii_alphanumeric() || c == '-' || c == '_';
        let page = site
            .filter(|_| view == nodex::ID && !note.is_empty() && note.chars().all(id))
            .and_then(|site| site.join(&format!("{NOTE_PATH}{note}")).ok())
            .ok_or_else(|| PortError::Failed("a note is a Nodex note's id".into()))?;
        match app.get_webview(&format!("{WEB}{view}")) {
            Some(webview) => webview
                .navigate(page)
                .map_err(|e| PortError::Failed(e.to_string()))?,
            None => {
                let pages = app.state::<FirstPage>();
                pages.0.lock().unwrap().insert(view.to_string(), page);
            }
        }
    }
    main_window::open_view(app, view);
    Ok(())
}

/// The page `module`'s new webview opens on, if one was asked for; once.
pub fn first_page(app: &AppHandle, module: &str) -> Option<Url> {
    app.try_state::<FirstPage>()?
        .0
        .lock()
        .unwrap()
        .remove(module)
}
