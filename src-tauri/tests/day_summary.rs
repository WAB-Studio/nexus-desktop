//! RF-44: "Your day" is read from what the modules already have, and its notification comes once per evening,
//! never during a recording and never when it is turned off.

mod common;

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use chrono::{NaiveDate, NaiveDateTime};
use nexus_lib::core::notices::Notices;
use nexus_lib::core::settings::DaySummarySettings;
use nexus_lib::day_summary::{self, AppTime, Due, Spent};
use nexus_lib::modules::timelog::event::{Activity, ActivityEvent};
use nexus_lib::modules::timelog::rules::Exclusions;
use nexus_lib::modules::timelog::summary::period_of;
use nexus_lib::ports::{NoticeMemory, Notification, Notifier, PortError};
use serde_json::json;
use uuid::Uuid;

#[derive(Default)]
struct CountingNotifier(AtomicUsize);

impl Notifier for CountingNotifier {
    fn notify(&self, _: Notification) -> Result<(), PortError> {
        self.0.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }
}

fn at(text: &str) -> NaiveDateTime {
    NaiveDateTime::parse_from_str(text, "%Y-%m-%d %H:%M").unwrap()
}

fn plain() -> Notification {
    Notification {
        title: "t".into(),
        body: "b".into(),
        actions: Vec::new(),
    }
}

#[test]
fn the_notification_comes_once_per_evening_and_never_while_recording_or_off() {
    let memory: Arc<dyn NoticeMemory> = common::temp_store();
    let notifier = Arc::new(CountingNotifier::default());
    let notices = Notices::new(notifier.clone(), memory);
    let on = DaySummarySettings::default();
    let off = DaySummarySettings {
        notify: false,
        ..DaySummarySettings::default()
    };
    let notify = |settings: &DaySummarySettings, now: &str, recording: bool| {
        day_summary::notify(&notices, settings, at(now), recording, plain)
    };

    assert!(!notify(&on, "2026-12-10 18:29", false), "before the hour");
    assert!(
        !notify(&off, "2026-12-10 19:00", false),
        "turned off in Settings"
    );
    assert!(!notify(&on, "2026-12-10 19:00", true), "a meeting records");
    assert!(
        notify(&on, "2026-12-10 19:05", false),
        "the recording ended"
    );
    assert!(!notify(&on, "2026-12-10 21:00", false), "once per day");
    assert!(notify(&on, "2026-12-11 18:30", false), "the next evening");
    assert_eq!(notifier.0.load(Ordering::SeqCst), 2);

    let custom = DaySummarySettings {
        notify: true,
        at: "20:15".into(),
    };
    assert!(
        !notify(&custom, "2026-12-12 20:00", false),
        "the person's own hour"
    );
    assert!(notify(&custom, "2026-12-12 20:15", false));
}

#[test]
fn the_sections_read_homefund_wordbook_and_timelog() {
    // `movement_totals` with `kind: expense`: the net is negative, sent as text; a zero currency is left out.
    let totals = json!({ "count": 3, "nets": [
        { "currency": "COP", "netCents": "-4590000" },
        { "currency": "USD", "netCents": 0 },
    ] });
    assert_eq!(
        day_summary::spent(&totals),
        vec![Spent {
            currency: "COP".into(),
            cents: 4_590_000
        }]
    );
    assert!(day_summary::spent(&json!({})).is_empty());

    // WordBook's `due_words`, as the fake WordBook answers it.
    let due = json!({ "words": [{ "word": "grudge", "translation": "rencor" }] });
    assert_eq!(
        day_summary::due(&due),
        Due {
            words: vec!["grudge".into()],
            more: false
        }
    );

    let day = NaiveDate::from_ymd_opt(2026, 12, 10).unwrap();
    let midnight = period_of(day).0;
    let event = |from: u64, minutes: u64, app: &str| ActivityEvent {
        id: Uuid::new_v4(),
        start: midnight + Duration::from_secs(from * 60),
        end: midnight + Duration::from_secs((from + minutes) * 60),
        activity: Activity::Window {
            app: app.into(),
            title: String::new(),
            url: None,
        },
    };
    let events = [
        event(480, 120, "code.exe"),
        event(600, 60, "excel.exe"),
        event(660, 30, "secret.exe"),
        event(690, 10, "slack.exe"),
        event(700, 5, "notepad.exe"),
        ActivityEvent {
            activity: Activity::Afk,
            ..event(705, 60, "")
        },
    ];
    let work = day_summary::work(day, &events, &Exclusions::parse("secret.exe"));
    assert_eq!(
        work.seconds,
        (120 + 60 + 10 + 5) * 60,
        "excluded and away time count nowhere"
    );
    assert_eq!(
        work.apps,
        vec![
            AppTime {
                app: "code.exe".into(),
                seconds: 7200
            },
            AppTime {
                app: "excel.exe".into(),
                seconds: 3600
            },
            AppTime {
                app: "slack.exe".into(),
                seconds: 600
            },
        ]
    );
}
