//! Windows toasts with action buttons (RF-36), through `tauri-winrt-notification`.

use std::sync::Arc;

use tauri::{App, AppHandle, Emitter};
use tauri_winrt_notification::{LoopableSound, Scenario, Sound, Toast};

use crate::core::notifications::{ALARM, GatedNotifier, REMINDER};
use crate::other_screen::{self, OtherScreenNotifier};
use crate::ports::{Notification, Notifier, PortError};

/// Rust-side event carrying the pressed button's `NotificationAction::id`; each feature listens for its own.
pub const NOTIFICATION_ACTION: &str = "notification-action";

pub struct ToastNotifier {
    app: AppHandle,
    app_id: String,
}

impl Notifier for ToastNotifier {
    fn notify(&self, notification: Notification) -> Result<(), PortError> {
        let mut toast = Toast::new(&self.app_id)
            .title(&notification.title)
            .text1(&notification.body);
        // RF-62: a reminder stays on screen with Windows' reminder sound; an alarm loops Windows' alarm sound.
        toast = match notification.kind.as_str() {
            REMINDER => toast
                .scenario(Scenario::Reminder)
                .sound(Some(Sound::Reminder)),
            ALARM => toast
                .scenario(Scenario::Alarm)
                .sound(Some(Sound::Loop(LoopableSound::Alarm))),
            _ => toast,
        };
        for action in &notification.actions {
            toast = toast.add_button(&action.label, &action.id);
        }
        let app = self.app.clone();
        // A click on the body carries no action: it does what a notification's only button does (open studyAid,
        // Meetings' settings), and nothing when there are several to choose from.
        let only = match notification.actions.as_slice() {
            [action] => Some(action.id.clone()),
            _ => None,
        };
        toast
            .on_activated(move |action| {
                if let Some(action) = action.or_else(|| only.clone()) {
                    // An emit fails only while the app closes: nothing is left to tell.
                    let _ = app.emit(NOTIFICATION_ACTION, action);
                }
                Ok(())
            })
            .show()
            .map_err(|e| PortError::Failed(e.to_string()))
    }
}

/// Registers `Arc<dyn Notifier>`. Windows only shows toasts for a registered AppUserModelID: the installer's
/// Start menu shortcut registers the bundle identifier; `tauri dev` borrows PowerShell's.
pub fn setup(app: &App) {
    let app_id = if cfg!(debug_assertions) {
        Toast::POWERSHELL_APP_ID.to_string()
    } else {
        app.config().identifier.clone()
    };
    let toast: Arc<dyn Notifier> = Arc::new(ToastNotifier {
        app: app.handle().clone(),
        app_id,
    });
    // RF-69: on another screen during a fullscreen game or a recording.
    let mut notifier: Arc<dyn Notifier> =
        Arc::new(OtherScreenNotifier::new(toast, app.handle().clone()));
    // RF-47: the one place every notification passes before Windows shows it.
    if let Some(gate) = crate::notifications::gate(app.handle()) {
        notifier = Arc::new(GatedNotifier::new(notifier, gate));
    }
    let handle = app.handle().clone();
    crate::modules::meetings::runtime::manage_notifier(app, notifier, move || {
        other_screen::other_monitor(&handle).is_some()
    });
}
