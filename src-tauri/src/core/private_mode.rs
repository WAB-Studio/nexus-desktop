//! RF-44: private mode pauses everything that observes the person (TimeLog, the microphone, meeting prompts,
//! notifications) for a chosen time. Nothing is recorded while it lasts, not even that it was on.

use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::ports::{Notification, Notifier, PortError};

/// How long it lasts once turned on.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Length {
    HalfHour,
    #[default]
    Hour,
    /// The only length that survives a restart.
    UntilOff,
}

impl Length {
    pub fn duration(self) -> Option<Duration> {
        match self {
            Length::HalfHour => Some(Duration::from_secs(30 * 60)),
            Length::Hour => Some(Duration::from_secs(60 * 60)),
            Length::UntilOff => None,
        }
    }
}

/// What the UI and the tray show, as `{ on, untilMs }`; `untilMs` is `null` while on "until turned off".
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivateStatus {
    pub on: bool,
    pub until_ms: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum State {
    Off,
    Until(SystemTime),
    UntilOff,
}

pub struct PrivateMode(Mutex<State>);

impl PrivateMode {
    /// At start: on only if it was left on "until turned off".
    pub fn restored(until_off: bool) -> Self {
        Self(Mutex::new(if until_off {
            State::UntilOff
        } else {
            State::Off
        }))
    }

    pub fn start(&self, length: Length, now: SystemTime) {
        *self.0.lock().unwrap() = match length.duration() {
            Some(duration) => State::Until(now + duration),
            None => State::UntilOff,
        };
    }

    pub fn end(&self) {
        *self.0.lock().unwrap() = State::Off;
    }

    /// Past its end time it is already off, even before the timer turns it off.
    pub fn is_on(&self, now: SystemTime) -> bool {
        match *self.0.lock().unwrap() {
            State::Off => false,
            State::Until(end) => now < end,
            State::UntilOff => true,
        }
    }

    pub fn status(&self, now: SystemTime) -> PrivateStatus {
        let until_ms = match *self.0.lock().unwrap() {
            State::Until(end) if now < end => end
                .duration_since(UNIX_EPOCH)
                .ok()
                .map(|d| d.as_millis() as u64),
            _ => None,
        };
        PrivateStatus {
            on: self.is_on(now),
            until_ms,
        }
    }

    /// Whether `settings.json` should keep it on for the next start.
    pub fn until_off(&self) -> bool {
        *self.0.lock().unwrap() == State::UntilOff
    }
}

/// Sits in front of the real `Notifier`: while private mode is on, notifications are dropped, not held.
pub struct PrivateNotifier {
    inner: Arc<dyn Notifier>,
    mode: Arc<PrivateMode>,
}

impl PrivateNotifier {
    pub fn new(inner: Arc<dyn Notifier>, mode: Arc<PrivateMode>) -> Self {
        Self { inner, mode }
    }
}

impl Notifier for PrivateNotifier {
    fn notify(&self, notification: Notification) -> Result<(), PortError> {
        if self.mode.is_on(SystemTime::now()) {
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
            self.0.lock().unwrap().push(notification.title);
            Ok(())
        }
    }

    fn notification(title: &str) -> Notification {
        Notification {
            title: title.into(),
            body: String::new(),
            actions: Vec::new(),
        }
    }

    #[test]
    fn a_timed_private_mode_ends_by_itself_and_never_survives_a_restart() {
        let now = SystemTime::now();
        let mode = PrivateMode::restored(false);
        mode.start(Length::HalfHour, now);
        assert!(mode.is_on(now + Duration::from_secs(29 * 60)));
        assert!(!mode.is_on(now + Duration::from_secs(30 * 60)));
        assert!(!mode.until_off());

        mode.start(Length::UntilOff, now);
        assert!(mode.is_on(now + Duration::from_secs(24 * 3600)));
        assert_eq!(mode.status(now).until_ms, None);
        assert!(mode.until_off());
        assert!(PrivateMode::restored(mode.until_off()).is_on(now));

        mode.end();
        assert!(!mode.is_on(now));
    }

    #[test]
    fn notifications_are_dropped_while_private_and_flow_again_after() {
        let fake = Arc::new(FakeNotifier::default());
        let mode = Arc::new(PrivateMode::restored(true));
        let notifier = PrivateNotifier::new(fake.clone(), mode.clone());
        notifier.notify(notification("hidden")).unwrap();
        mode.end();
        notifier.notify(notification("shown")).unwrap();
        assert_eq!(*fake.0.lock().unwrap(), ["shown"]);
    }
}
