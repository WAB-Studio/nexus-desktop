//! RF-64: the first-run privacy screen. Accepting starts what waited for it: TimeLog's tracker, studyAid's connection
//! and, if switched on, Hey Nexus.

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::core::consent::{self, Consent, POLICY_VERSION};
use crate::modules::{studyaid, timelog};
use crate::settings::{SettingsError, SettingsState};
use crate::{tray, wake};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsentView {
    accepted: bool,
    version: u32,
}

#[tauri::command(async)]
pub fn consent(state: State<SettingsState>) -> ConsentView {
    ConsentView {
        accepted: consent::accepted(&state.get()),
        version: POLICY_VERSION,
    }
}

/// `version` is the one the screen showed: an older screen can't accept a newer policy.
#[tauri::command(async)]
pub fn accept_terms(
    app: AppHandle,
    state: State<SettingsState>,
    version: u32,
) -> Result<(), SettingsError> {
    if version != POLICY_VERSION {
        return Err(SettingsError::InvalidValue(format!("policy {version}")));
    }
    state.update(|s| {
        if s.consent.is_none() {
            // The first start: nothing in this version is new to them.
            s.studyaid_news = Some(app.package_info().version.to_string());
        }
        s.consent = Some(Consent {
            version,
            accepted_at: chrono::Utc::now().to_rfc3339(),
            first: s.consent.as_ref().map_or(version, |before| before.first),
        })
    })?;
    timelog::runtime::follow_switch(&app);
    studyaid::runtime::follow(&app);
    wake::set_enabled(&app, state.get().wake_word);
    tray::refresh(&app);
    Ok(())
}

/// The screen's Quit: nothing was accepted, so nothing ran.
#[tauri::command(async)]
pub fn quit(app: AppHandle) {
    app.exit(0);
}
