//! RF-47: which notifications and prompts Nexus may show. Each kind has a switch in Settings › Focus, and
//! the tray mutes them all for a while. Checked only where they are shown (`GatedNotifier` in front of the OS
//! notifier, and the meeting prompt window), never by whoever raises them.

use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::ports::{Notification, Notifier, PortError};

/// Every kind, in Settings' order. Adding one is one line here plus its label in `ui/i18n/*/notifications.json`
/// (`kinds.<area>.<name>`); whoever raises it sets `Notification::kind` (or asks `allows` for a prompt).
pub const KINDS: &[&str] = &[
    MEETING_PROMPT,
    MEETING_RECOVER,
    "meetings.deepgram_key",
    "homefund.inbox",
    "homefund.inbox_failed",
    "homefund.budget",
    "homefund.due",
    SUBSCRIPTION,
    STUDY_REMINDER,
    FOCUS_CLOSED,
    REMINDER,
    SLACK_MESSAGE,
];
/// RF-68: Slack flashed its minimized window's taskbar button.
pub const SLACK_MESSAGE: &str = "slack.message";
/// Focus mode closed a game or blocked a site (RF-59).
pub const FOCUS_CLOSED: &str = "focus.closed";
/// A reminder the person or another Claude app set (RF-62); its switch also covers alarms.
pub const REMINDER: &str = "reminders.reminder";
/// An alarm (RF-62): not a switch of its own, and the tray's mute doesn't silence it, as it never silences the Discord
/// question: the person asked for it.
pub const ALARM: &str = "reminders.alarm";
/// A subscription about to renew or getting dearer (RF-46).
pub const SUBSCRIPTION: &str = "homefund.subscription";
/// RF-60: studyAid's weekly goals fall behind or, with goals off, days go by without a session.
pub const STUDY_REMINDER: &str = "studyaid.reminder";
/// "Record this meeting?": off, detection shows nothing.
pub const MEETING_PROMPT: &str = "meetings.prompt";
/// "A recording was cut short: keep it?" after a crash.
pub const MEETING_RECOVER: &str = "meetings.recover";

/// For how long the tray mutes everything.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mute {
    /// Unix ms when it ends by itself (an hour, or tomorrow's midnight).
    Until(u64),
    UntilOn,
}

/// What `settings.json` keeps: the kinds switched off and the mute, if any.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct NotificationSettings {
    pub off: BTreeSet<String>,
    pub muted: Option<Mute>,
}

pub struct NotificationGate(Mutex<NotificationSettings>);

impl NotificationGate {
    pub fn new(saved: NotificationSettings) -> Self {
        Self(Mutex::new(saved))
    }

    pub fn allows(&self, kind: &str, now: SystemTime) -> bool {
        let settings = self.0.lock().unwrap();
        if kind == ALARM {
            return !settings.off.contains(REMINDER);
        }
        !settings.off.contains(kind) && !muted(settings.muted, now)
    }

    /// The mute still running, if any: one whose time passed counts as gone.
    pub fn muted(&self, now: SystemTime) -> Option<Mute> {
        let mute = self.0.lock().unwrap().muted;
        mute.filter(|&mute| muted(Some(mute), now))
    }

    pub fn set_kind(&self, kind: &str, on: bool) -> NotificationSettings {
        let mut settings = self.0.lock().unwrap();
        if on {
            settings.off.remove(kind);
        } else {
            settings.off.insert(kind.to_string());
        }
        settings.clone()
    }

    pub fn set_mute(&self, mute: Option<Mute>) -> NotificationSettings {
        let mut settings = self.0.lock().unwrap();
        settings.muted = mute;
        settings.clone()
    }

    pub fn settings(&self) -> NotificationSettings {
        self.0.lock().unwrap().clone()
    }
}

fn muted(mute: Option<Mute>, now: SystemTime) -> bool {
    match mute {
        None => false,
        Some(Mute::UntilOn) => true,
        Some(Mute::Until(ms)) => now < UNIX_EPOCH + Duration::from_millis(ms),
    }
}

/// In front of the OS notifier: a notification whose kind is off, or any while muted, is dropped, not held.
pub struct GatedNotifier {
    inner: Arc<dyn Notifier>,
    gate: Arc<NotificationGate>,
}

impl GatedNotifier {
    pub fn new(inner: Arc<dyn Notifier>, gate: Arc<NotificationGate>) -> Self {
        Self { inner, gate }
    }
}

impl Notifier for GatedNotifier {
    fn notify(&self, notification: Notification) -> Result<(), PortError> {
        if !self.gate.allows(&notification.kind, SystemTime::now()) {
            log::info!(
                "notification not shown: {} is off or muted",
                notification.kind
            );
            return Ok(());
        }
        self.inner.notify(notification)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Default)]
    struct FakeNotifier(Mutex<Vec<String>>);

    impl Notifier for FakeNotifier {
        fn notify(&self, notification: Notification) -> Result<(), PortError> {
            self.0.lock().unwrap().push(notification.kind);
            Ok(())
        }
    }

    fn notification(kind: &str) -> Notification {
        Notification {
            kind: kind.into(),
            title: String::new(),
            body: String::new(),
            actions: Vec::new(),
        }
    }

    #[test]
    fn a_kind_switched_off_is_never_shown_and_the_others_are() {
        let fake = Arc::new(FakeNotifier::default());
        let gate = Arc::new(NotificationGate::new(NotificationSettings::default()));
        let notifier = GatedNotifier::new(fake.clone(), gate.clone());
        gate.set_kind("homefund.budget", false);
        notifier.notify(notification("homefund.budget")).unwrap();
        notifier.notify(notification("homefund.inbox")).unwrap();
        gate.set_kind("homefund.budget", true);
        notifier.notify(notification("homefund.budget")).unwrap();
        assert_eq!(
            *fake.0.lock().unwrap(),
            ["homefund.inbox", "homefund.budget"]
        );
    }

    #[test]
    fn a_timed_mute_silences_every_kind_until_it_ends() {
        let now = SystemTime::now();
        let in_an_hour = now + Duration::from_secs(3600);
        let ms = in_an_hour.duration_since(UNIX_EPOCH).unwrap().as_millis() as u64;
        let gate = NotificationGate::new(NotificationSettings::default());
        gate.set_mute(Some(Mute::Until(ms)));
        assert!(KINDS.iter().all(|kind| !gate.allows(kind, now)));
        assert!(gate.allows(MEETING_PROMPT, in_an_hour));
        assert_eq!(gate.muted(in_an_hour), None);

        gate.set_mute(Some(Mute::UntilOn));
        assert!(!gate.allows(MEETING_PROMPT, in_an_hour + Duration::from_secs(86_400)));
        // RF-62: an alarm rings through the mute, but not with reminders switched off.
        assert!(gate.allows(ALARM, now));
        gate.set_kind(REMINDER, false);
        assert!(!gate.allows(ALARM, now));
    }
}
