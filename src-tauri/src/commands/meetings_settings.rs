//! Meetings' settings pages and search, as Meeting Transcriber has them: General, Deepgram, Summaries
//! (with RF-30's approval), Nodex, terminology corrections and full-text search.

use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::adapters::claude::{self, ClaudeInterpreter};
use crate::adapters::deepgram::{self, Deepgram};
use crate::commands::modules::Registry;
use crate::core::outbox::Outbox;
use crate::core::settings::MeetingsSettings;
use crate::modules::meetings::corrections::Correction;
use crate::modules::meetings::cost;
use crate::modules::meetings::processing::Ports;
use crate::modules::meetings::runtime::{self, MeetingsState, Root};
use crate::modules::meetings::search::{self, Match};
use crate::modules::meetings::service::MeetingError;
use crate::modules::meetings::service::start::LANGUAGES;
use crate::modules::meetings::sync::{self, NoteState, Removed};
use crate::modules::meetings::{manifest, mcp, note_wait};
use crate::ports::PortError;
use crate::ports::extractor::Extractor;
use crate::ports::meeting_library::MeetingLibrary;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{SecretStore, Store};
use crate::settings::{SettingsError, SettingsState};
use crate::testing::TestMcp;

/// What the General, Deepgram and Summaries pages show.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeetingsSettingsView {
    settings: MeetingsSettings,
    claude_models: &'static [&'static str],
    default_summary_model: &'static str,
    deepgram_model: &'static str,
    /// `None` when the credential store could not be read: unknown, not "no key".
    has_deepgram_key: Option<bool>,
    /// A meeting gets captions and a transcript: a key, or the fake Deepgram while the test MCP is on (RNF-07).
    transcribes: bool,
    /// An hour of meeting, both channels, in millionths of a dollar: one language, and mixed.
    hour_micros: u64,
    hour_mixed_micros: u64,
    /// RF-33: where the read-only meetings MCP listens, and the key it asks for (`None` if the credential store
    /// failed).
    mcp_url: String,
    mcp_key: Option<String>,
}

#[tauri::command(async)]
pub fn meetings_settings(
    app: AppHandle,
    state: State<'_, SettingsState>,
    secrets: State<'_, Arc<dyn SecretStore>>,
) -> MeetingsSettingsView {
    const HOUR_MS: u64 = 3_600_000;
    let has_deepgram_key = deepgram::saved_key(secrets.inner().as_ref())
        .ok()
        .map(|key| key.is_some());
    let testing = app.try_state::<TestMcp>().is_some_and(|t| t.testing());
    MeetingsSettingsView {
        settings: state.get().meetings,
        claude_models: claude::MODELS,
        default_summary_model: claude::EXTRACT_MODEL,
        deepgram_model: deepgram::MODEL,
        has_deepgram_key,
        transcribes: has_deepgram_key == Some(true) || testing,
        hour_micros: cost::estimate_micros(HOUR_MS, Some("es")),
        hour_mixed_micros: cost::estimate_micros(HOUR_MS, None),
        mcp_url: format!("http://127.0.0.1:{}/mcp", mcp::PORT),
        mcp_key: mcp::key(secrets.inner().as_ref())
            .inspect_err(|e| log::warn!("meetings MCP key: {e}"))
            .ok(),
    }
}

/// Saves the pages' settings and applies them to the next summary and the next detected meeting.
#[tauri::command(async)]
pub fn set_meetings_settings(
    app: AppHandle,
    state: State<'_, SettingsState>,
    settings: MeetingsSettings,
) -> Result<(), SettingsError> {
    if let Some(language) = settings
        .language
        .as_deref()
        .filter(|l| !LANGUAGES.contains(l))
    {
        return Err(SettingsError::InvalidValue(language.into()));
    }
    if let Some(model) = settings
        .summary_model
        .as_deref()
        .filter(|m| !claude::MODELS.contains(m))
    {
        return Err(SettingsError::InvalidValue(model.into()));
    }
    log::info!(
        "settings: meetings saved (after a meeting {:?}, Nodex {})",
        settings.after_meeting,
        settings.sync_nodex
    );
    apply(&app, &settings);
    state.update(|s| s.meetings = settings)
}

/// MT's "Test" by the Claude Code path: a tiny answer from the summaries' model and effort, so a session that
/// doesn't answer shows here and not when a meeting ends.
#[tauri::command]
pub async fn test_meeting_summaries(claude: State<'_, ClaudeInterpreter>) -> Result<(), PortError> {
    let schema = serde_json::json!({
        "type": "object",
        "properties": { "ok": { "type": "boolean" } },
        "required": ["ok"],
    });
    claude
        .extract("Answer with ok set to true.", "Test.", &schema)
        .await
        .map(|_| ())
        .inspect_err(|e| log::warn!("summaries' Claude test failed: {e}"))
}

/// At start and on every change.
pub fn apply(app: &AppHandle, settings: &MeetingsSettings) {
    if let Some(claude) = app.try_state::<ClaudeInterpreter>() {
        claude.set_extract(
            settings.summary_model.as_deref(),
            settings.summary_effort.as_str(),
        );
    }
    if let Some(meetings) = app.try_state::<MeetingsState>() {
        meetings.lock().unwrap().language = settings.language.clone();
    }
}

#[tauri::command]
pub async fn meeting_corrections(
    library: State<'_, Arc<dyn MeetingLibrary>>,
) -> Result<Vec<Correction>, PortError> {
    library.corrections()
}

/// Adds a correction, or changes the one with its id. Applied when meetings are read, never saved into them.
#[tauri::command]
pub async fn save_meeting_correction(
    library: State<'_, Arc<dyn MeetingLibrary>>,
    correction: Correction,
) -> Result<(), PortError> {
    if correction.wrong.trim().is_empty() || correction.right.trim().is_empty() {
        return Err(PortError::Failed("a correction needs both texts".into()));
    }
    library.save_correction(&correction)
}

#[tauri::command]
pub async fn delete_meeting_correction(
    library: State<'_, Arc<dyn MeetingLibrary>>,
    id: Uuid,
) -> Result<(), PortError> {
    library.delete_correction(id)
}

/// Every meeting whose title, summary, items, transcript, labels or people hold all the typed words.
#[tauri::command]
pub async fn find_meetings(
    library: State<'_, Arc<dyn MeetingLibrary>>,
    query: String,
) -> Result<Vec<Match>, PortError> {
    match search::fts_query(&query) {
        Some(query) => library.search(&query),
        None => Ok(Vec::new()),
    }
}

/// RF-30: Deepgram's estimated cost for a meeting waiting for approval, in millionths of a dollar.
#[tauri::command]
pub async fn meeting_cost(root: State<'_, Root>, id: Uuid) -> Result<u64, MeetingError> {
    let m = manifest::read(&root.0.join(id.to_string()))?;
    let length = m
        .ended_at_ms
        .unwrap_or(m.started_at_ms)
        .saturating_sub(m.started_at_ms);
    Ok(cost::estimate_micros(length, m.language.as_deref()))
}

/// RF-30: the person approves paying for it (and the meetings held with it); processing goes on.
#[tauri::command]
pub async fn approve_meeting(
    app: AppHandle,
    id: Uuid,
    summarise: bool,
) -> Result<(), MeetingError> {
    app.state::<MeetingsState>()
        .lock()
        .unwrap()
        .approve(id, summarise)?;
    runtime::log_refresh(&app);
    Ok(())
}

/// Every meeting's Nodex note state (Meetings settings › Summaries › Nodex).
#[tauri::command]
pub async fn meeting_notes(
    library: State<'_, Arc<dyn MeetingLibrary>>,
) -> Result<Vec<NoteState>, PortError> {
    library.notes()
}

/// Sends a summarised meeting's note to Nodex again, or for the first time (RF-32). A note gone from Nodex is the
/// detail's "Send to Nodex" (RF-65): a new note, a click of its own, so it goes with "Sync to Nodex" off too.
#[tauri::command]
pub async fn send_meeting_note(app: AppHandle, id: Uuid) -> Result<(), PortError> {
    let store = app.state::<Arc<dyn MeetingStore>>();
    let gone = matches!(store.note_removed(id)?, Some((Removed::Gone, _)));
    if !gone && !note_wait::on(&app) {
        return Err(PortError::Failed("sync to Nodex is off".into()));
    }
    let not_ready = || PortError::Unavailable("meetings are not set up".into());
    let transcriber = app.try_state::<Deepgram>().ok_or_else(not_ready)?;
    let extractor = app.try_state::<ClaudeInterpreter>().ok_or_else(not_ready)?;
    let outbox = app.try_state::<Arc<Outbox>>().ok_or_else(not_ready)?;
    let ports = Ports {
        transcriber: transcriber.inner(),
        extractor: extractor.inner(),
        registry: app.state::<Registry>().inner(),
        outbox: outbox.as_ref(),
        store: store.inner().as_ref(),
        library: app.state::<Arc<dyn MeetingLibrary>>().inner().as_ref(),
        // Only the note is sent again.
        summarise: false,
        chosen: Vec::new(),
        suggest_labels: false,
        nodex: true,
    };
    let all = ports.library.corrections()?;
    let sent = if gone {
        sync::send_again(id, &app.state::<Root>().0, &ports, &all).await
    } else {
        let history = app.state::<Arc<dyn Store>>().history().await?;
        sync::resend(id, &app.state::<Root>().0, &ports, &all, &history).await
    };
    // Meetings keeps its list in the view: sent from Meetings ⚙, an open meeting would still show its note unsent.
    // An emit fails only while the app closes: nothing is left to tell.
    let _ = app.emit(runtime::HISTORY_CHANGED, ());
    sent
}
