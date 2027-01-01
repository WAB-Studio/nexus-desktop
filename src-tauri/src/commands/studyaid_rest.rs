//! studyAid's breaks (RF-34): the one being taken, and the notice at its end.

use tauri::{AppHandle, State};

use crate::adapters::windows::fullscreen;
use crate::core::settings::BreakNotice;
use crate::modules::studyaid::rest::{self, Break};
use crate::settings::{SettingsError, SettingsState};

/// The break being taken; `None` once the student goes on.
#[tauri::command(async)]
pub fn studyaid_break(app: AppHandle, rest: Option<Break>) {
    rest::take(&app, rest);
}

/// Whether the window shows studyAid's view.
#[tauri::command(async)]
pub fn studyaid_shown(app: AppHandle, shown: bool) {
    rest::shown(&app, shown);
}

/// `None` where Windows can't say "Do not disturb": it would never show.
#[tauri::command(async)]
pub fn studyaid_break_notice(settings: State<SettingsState>) -> Option<BreakNotice> {
    fullscreen::says_do_not_disturb().then(|| settings.get().break_notice)
}

#[tauri::command(async)]
pub fn set_studyaid_break_notice(app: AppHandle, notice: BreakNotice) -> Result<(), SettingsError> {
    rest::set_notice(&app, notice)
}
