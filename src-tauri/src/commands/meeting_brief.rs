//! RF-44: the brief behind "Record this meeting?"'s "Context" link.

use std::sync::Arc;

use serde_json::json;
use tauri::State;

use crate::core::options::list_rows;
use crate::modules::meetings::brief::{self, Brief, NoteHit};
use crate::modules::meetings::corrections;
use crate::modules::meetings::detect::MeetingApp;
use crate::modules::nodex::NodexConnector;
use crate::ports::meeting_library::MeetingLibrary;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{ModuleConnector, PortError};
use crate::settings::SettingsState;

/// Only the newest meetings are looked at, so the brief stays quick with a long history.
const LOOK_AT: usize = 200;
const NOTES: usize = 3;

/// Empty when turned off in Settings › Meetings. Nodex not answering only leaves the notes out.
#[tauri::command]
pub async fn meeting_brief(
    settings: State<'_, SettingsState>,
    meetings: State<'_, Arc<dyn MeetingStore>>,
    library: State<'_, Arc<dyn MeetingLibrary>>,
    nodex: State<'_, Arc<NodexConnector>>,
    app: MeetingApp,
    title: String,
) -> Result<Brief, PortError> {
    if !settings.get().meetings.brief {
        return Ok(Brief::default());
    }
    let all = library.corrections()?;
    let mut past = Vec::new();
    for listed in meetings.list()?.into_iter().take(LOOK_AT) {
        if let Some(mut detail) = meetings.detail(listed.id)? {
            corrections::correct_detail(&mut detail, &all);
            past.push(detail);
        }
    }
    let app = serde_json::to_value(app).expect("apps serialize as strings");
    let mut found = brief::brief(app.as_str().unwrap_or_default(), &title, &past);
    if let Some(query) = brief::note_query(&title, &found) {
        match nodex.query("search_notes", json!({ "query": query })).await {
            Ok(rows) => found.notes = notes(&rows),
            Err(e) => log::info!("meeting brief without Nodex notes: {e}"),
        }
    }
    Ok(found)
}

/// Nodex's hits, whatever their excerpt field is called.
fn notes(rows: &serde_json::Value) -> Vec<NoteHit> {
    list_rows(rows)
        .iter()
        .filter_map(|row| {
            Some(NoteHit {
                title: row["title"].as_str().or(row["path"].as_str())?.to_string(),
                excerpt: ["excerpt", "snippet"]
                    .iter()
                    .find_map(|k| row[*k].as_str())
                    .map(String::from),
            })
        })
        .take(NOTES)
        .collect()
}
