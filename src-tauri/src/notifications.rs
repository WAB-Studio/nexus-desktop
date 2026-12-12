//! RF-47 at runtime: the gate built from `settings.json`, Settings' switches and the tray's mute with its timer.

use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::{Local, TimeZone};
use serde::Serialize;
use tauri::{App, AppHandle, Emitter, Manager, Runtime};

use crate::core::notifications::{KINDS, Mute, NotificationGate, NotificationSettings};
use crate::settings::{SettingsError, SettingsState};
use crate::{modules, tray};

/// Event with the new `NotificationsView`, for Settings.
pub const CHANGED: &str = "notifications-changed";

/// The tray's choices.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum MuteFor {
    Hour,
    UntilTomorrow,
    UntilOn,
}

/// The notification switches in Settings › Focus, as `{ kinds: [{ kind, on }], muted }`.
#[derive(Clone, Serialize)]
pub struct NotificationsView {
    kinds: Vec<KindView>,
    muted: Option<Mute>,
}

#[derive(Clone, Serialize)]
struct KindView {
    kind: &'static str,
    on: bool,
}

/// After the settings, before the tray, the notifier and the meetings, which read it.
pub fn setup(app: &App) {
    let saved = app.state::<SettingsState>().get().notifications;
    let gate = Arc::new(NotificationGate::new(saved));
    if let Some(Mute::Until(ms)) = gate.muted(SystemTime::now()) {
        end_later(app.handle(), ms);
    }
    app.manage(gate);
}

pub fn gate<R: Runtime>(app: &AppHandle<R>) -> Option<Arc<NotificationGate>> {
    app.try_state::<Arc<NotificationGate>>()
        .map(|gate| gate.inner().clone())
}

/// For prompts, which are windows rather than notifications.
pub fn allows<R: Runtime>(app: &AppHandle<R>, kind: &str) -> bool {
    gate(app).is_none_or(|gate| gate.allows(kind, SystemTime::now()))
}

pub fn muted(app: &AppHandle) -> Option<Mute> {
    gate(app).and_then(|gate| gate.muted(SystemTime::now()))
}

pub fn view(app: &AppHandle) -> NotificationsView {
    let settings = gate(app).map(|gate| gate.settings()).unwrap_or_default();
    NotificationsView {
        kinds: KINDS
            .iter()
            .map(|&kind| KindView {
                kind,
                on: !settings.off.contains(kind),
            })
            .collect(),
        muted: muted(app),
    }
}

pub fn set_kind(app: &AppHandle, kind: &str, on: bool) -> Result<(), SettingsError> {
    if !KINDS.contains(&kind) {
        return Err(SettingsError::InvalidValue(kind.to_string()));
    }
    let Some(gate) = gate(app) else {
        return Ok(());
    };
    let saved = save(app, gate.set_kind(kind, on));
    changed(app);
    saved
}

pub fn mute(app: &AppHandle, length: MuteFor) {
    let Some(gate) = gate(app) else {
        return;
    };
    let mute = match length {
        MuteFor::Hour => Mute::Until(ms(SystemTime::now() + Duration::from_secs(3600))),
        MuteFor::UntilTomorrow => Mute::Until(tomorrow_ms()),
        MuteFor::UntilOn => Mute::UntilOn,
    };
    if let Mute::Until(ms) = mute {
        end_later(app, ms);
    }
    if let Err(e) = save(app, gate.set_mute(Some(mute))) {
        log::warn!("notifications: mute not saved: {e}");
    }
    changed(app);
}

pub fn unmute(app: &AppHandle) {
    if let Some(gate) = gate(app)
        && let Err(e) = save(app, gate.set_mute(None))
    {
        log::warn!("notifications: unmute not saved: {e}");
    }
    changed(app);
}

/// A timed mute ends by itself; one replaced meanwhile is left alone.
fn end_later(app: &AppHandle, ms: u64) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let wait = (UNIX_EPOCH + Duration::from_millis(ms))
            .duration_since(SystemTime::now())
            .unwrap_or_default();
        tokio::time::sleep(wait).await;
        let Some(gate) = gate(&app) else {
            return;
        };
        if gate.settings().muted == Some(Mute::Until(ms)) {
            unmute(&app);
        }
    });
}

fn tomorrow_ms() -> u64 {
    let midnight = Local::now()
        .date_naive()
        .succ_opt()
        .and_then(|day| day.and_hms_opt(0, 0, 0))
        .and_then(|at| Local.from_local_datetime(&at).earliest());
    match midnight {
        Some(at) => at.timestamp_millis() as u64,
        None => ms(SystemTime::now() + Duration::from_secs(86_400)),
    }
}

fn ms(at: SystemTime) -> u64 {
    at.duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn save(app: &AppHandle, notifications: NotificationSettings) -> Result<(), SettingsError> {
    let saved = app
        .state::<SettingsState>()
        .update(|settings| settings.notifications = notifications);
    if let Err(e) = &saved {
        log::warn!("notification settings not saved: {e}");
    }
    saved
}

/// The tray's indicator, Settings, and the meeting prompt window (a prompt held back shows, or one goes).
fn changed(app: &AppHandle) {
    tray::set_muted(app, muted(app));
    if let Err(e) = app.emit(CHANGED, view(app)) {
        log::warn!("notification settings not sent: {e}");
    }
    modules::meetings::runtime::log_refresh(app);
}
