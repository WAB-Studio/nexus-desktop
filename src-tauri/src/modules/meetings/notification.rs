//! RF-28: each recording's notification, a card in the prompt window at the bottom right. It shows while the main
//! window is minimized or closed to the tray, unless its switch is off or its × closed it since the last minimize.

use std::sync::Mutex;

use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager};
use uuid::Uuid;

use super::overview::{Current, Stage};
use super::runtime::{self, PROMPT_WINDOW, lock};
use crate::settings::{SettingsError, SettingsState};

/// Event with the recordings whose notification shows, for the prompt window.
pub const SHOWN_CHANGED: &str = "meeting-notifications-changed";
/// A 380 px card inside the page's 12 px margin.
pub const WIDTH: f64 = 404.0;
pub const HEIGHT: f64 = 200.0;
/// Several cards stack up to this; beyond it the window scrolls.
const MAX_HEIGHT: f64 = 640.0;
const MARGIN: f64 = 16.0;

pub struct NotificationState {
    /// The main window is minimized or closed; Nexus starts without it.
    away: bool,
    /// Closed with their × since the main window last went away.
    closed: Vec<Uuid>,
}

impl Default for NotificationState {
    fn default() -> Self {
        Self {
            away: true,
            closed: Vec::new(),
        }
    }
}

pub type NotificationLock = Mutex<NotificationState>;

/// The switch in Meetings settings › General; on unless turned off.
pub fn on(app: &AppHandle) -> bool {
    app.state::<SettingsState>()
        .get()
        .meeting_notification
        .unwrap_or(true)
}

pub fn set_on(app: &AppHandle, on: bool) -> Result<(), SettingsError> {
    let saved = app
        .state::<SettingsState>()
        .update(|s| s.meeting_notification = Some(on));
    runtime::log_refresh(app);
    saved
}

/// The main window was minimized, restored, focused or closed. Going away opens every closed notification again.
pub fn main_window(app: &AppHandle, away: bool) {
    // The window can open before the meetings are set up.
    let Some(state) = app.try_state::<NotificationLock>() else {
        return;
    };
    {
        let mut state = lock(&state);
        if state.away == away {
            return;
        }
        state.away = away;
        if away {
            state.closed.clear();
        }
    }
    runtime::log_refresh(app);
}

pub fn close(app: &AppHandle, id: Uuid) {
    lock(&app.state::<NotificationLock>()).closed.push(id);
    runtime::log_refresh(app);
}

/// The recordings in `now` whose notification shows.
pub fn shown(app: &AppHandle, now: &[Current]) -> Vec<Uuid> {
    let held = app.state::<NotificationLock>();
    let state = lock(&held);
    if !state.away || !on(app) {
        return Vec::new();
    }
    now.iter()
        .filter(|m| matches!(m.stage, Stage::Recording { .. }) && !state.closed.contains(&m.id))
        .map(|m| m.id)
        .collect()
}

/// The window as tall as its content (`height`, logical), up to `MAX_HEIGHT`, at the bottom right.
pub fn place(app: &AppHandle, height: f64) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window(PROMPT_WINDOW) else {
        return Ok(());
    };
    let height = height.clamp(1.0, MAX_HEIGHT);
    window.set_size(LogicalSize::new(WIDTH, height))?;
    if let Some(spot) = spot(app, height)? {
        window.set_position(spot)?;
    }
    Ok(())
}

/// The bottom right of the primary display's work area, as Windows' own notifications.
pub fn spot(app: &AppHandle, height: f64) -> tauri::Result<Option<LogicalPosition<f64>>> {
    let Some(primary) = app.primary_monitor()? else {
        return Ok(None);
    };
    let area = primary.work_area();
    let scale = primary.scale_factor();
    let right = f64::from(area.position.x + area.size.width as i32) / scale;
    let bottom = f64::from(area.position.y + area.size.height as i32) / scale;
    Ok(Some(LogicalPosition::new(
        right - WIDTH - MARGIN,
        bottom - height - MARGIN,
    )))
}
