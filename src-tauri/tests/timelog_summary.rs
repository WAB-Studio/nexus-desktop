//! Test plan, flow 4 (summary side): events → the daily summary in the uploader's contract, with excluded and
//! private time left out and Bogotá days. The cases are ported from `timelog-sync`'s `test_timelog.py`.

mod common;

use std::time::{Duration, UNIX_EPOCH};

use chrono::NaiveDate;
use nexus_lib::modules::timelog::event::{Activity, ActivityEvent};
use nexus_lib::modules::timelog::rules::{DEFAULT_EXCLUSIONS, Exclusions};
use nexus_lib::modules::timelog::summary::{self, period_of};
use serde_json::{Value, json};
use uuid::Uuid;

fn window(app: &str, title: &str, url: Option<&str>) -> Activity {
    Activity::Window {
        app: app.into(),
        title: title.into(),
        url: url.map(str::to_string),
    }
}

const ON: &str = "2026-10-29";

/// An event of `seconds` starting `offset` seconds after Bogotá's midnight of `ON`.
fn at(offset: f64, seconds: f64, activity: Activity) -> ActivityEvent {
    let start = period_of(day(ON)).0 + Duration::from_secs_f64(offset);
    let end = start + Duration::from_secs_f64(seconds);
    let id = Uuid::new_v4();
    ActivityEvent {
        id,
        start,
        end,
        activity,
    }
}

fn app(name: &str) -> Activity {
    window(name, "", None)
}

fn tab(title: &str, url: &str) -> Activity {
    window("chrome.exe", title, Some(url))
}

fn day(text: &str) -> NaiveDate {
    text.parse().unwrap()
}

/// `on`'s summary in the upload body.
fn summary_of(on: &str, events: Vec<ActivityEvent>, skip: &str) -> Value {
    let body = summary::payload("PC", &[(day(on), events)], &Exclusions::parse(skip));
    body["days"][0].clone()
}

#[test]
fn the_summary_has_the_uploaders_shape_and_never_an_event_or_a_query() {
    let events = vec![
        at(0.0, 3000.0, window("Code.exe", "main.rs - nexus", None)),
        at(3000.0, 60.9, tab("Repo", "https://github.com/a")),
        at(
            3061.0,
            100.0,
            tab("Repo", "https://www.github.com/a?token=SECRET#x"),
        ),
        // A page nothing placed: the browser's time only.
        at(3161.0, 40.0, app("chrome.exe")),
        at(3201.0, 900.0, Activity::Afk),
        at(4101.0, 20.0, window("Slack.exe", "general | Slack", None)),
        at(4121.0, 0.4, window("idle.exe", "x", None)),
    ];
    let body = summary::payload("PC", &[(day(ON), events)], &Exclusions::parse(""));
    assert_eq!(
        body,
        json!({ "device": "PC", "days": [{
            "day": "2026-10-29",
            "apps": [
                { "app": "Code.exe", "seconds": 3000 },
                { "app": "chrome.exe", "seconds": 200 },
                { "app": "Slack.exe", "seconds": 20 },
            ],
            "windows": [
                { "app": "Code.exe", "title": "main.rs - nexus", "seconds": 3000 },
                { "app": "Slack.exe", "title": "general | Slack", "seconds": 20 },
            ],
            "sites": [{ "host": "github.com", "seconds": 160 }],
            "pages": [{ "host": "github.com", "url": "https://github.com/a", "title": "Repo", "seconds": 160 }],
        }]})
    );
    let keys: Vec<_> = body["days"][0].as_object().unwrap().keys().collect();
    assert_eq!(keys, ["day", "apps", "windows", "sites", "pages"]);
    assert!(!body.to_string().contains("SECRET"));
}

#[test]
fn excluded_and_private_time_never_reaches_the_summary() {
    let events = vec![
        at(0.0, 300.0, window("KeePassXC.exe", "Vault", None)),
        at(300.0, 50.0, window("1Password.exe", "Vault", None)),
        at(350.0, 100.0, window("Bitwarden.exe", "Vault", None)),
        at(450.0, 60.0, window("Code.exe", "a.py", None)),
        at(
            510.0,
            600.0,
            tab("Mis cuentas", "https://www.bancolombia.com/personas"),
        ),
        at(1110.0, 60.0, tab("a", "https://github.com/a")),
        at(
            1170.0,
            10.0,
            tab("a - Navegación privada", "https://a.com/"),
        ),
        at(
            1180.0,
            70.0,
            window("WindowsTerminal.exe", "Incognito sketch", None),
        ),
        // Saved by an older build: the rules apply again before anything goes up.
        at(1250.0, 30.0, window("Proton Pass.exe", "Vault", None)),
        at(1280.0, 20.0, tab("Cuenta", "https://app.nu.com.co/cuenta")),
        at(
            1300.0,
            40.0,
            window("WindowsTerminal.exe", "✳ Fix the bank bug", None),
        ),
        at(
            1340.0,
            30.0,
            window("cmd.exe", "Command Prompt - git push", None),
        ),
        // What capture keeps of Claude Code's title stays.
        at(
            1370.0,
            20.0,
            window("WindowsTerminal.exe", "Claude Code", None),
        ),
    ];
    let summary = summary_of(ON, events, DEFAULT_EXCLUSIONS);
    assert_eq!(
        summary,
        json!({
            "day": "2026-10-29",
            "apps": [
                { "app": "chrome.exe", "seconds": 690 },
                { "app": "WindowsTerminal.exe", "seconds": 130 },
                { "app": "Code.exe", "seconds": 60 },
                { "app": "cmd.exe", "seconds": 30 },
            ],
            "windows": [
                { "app": "Code.exe", "title": "a.py", "seconds": 60 },
                { "app": "WindowsTerminal.exe", "title": "Claude Code", "seconds": 60 },
            ],
            "sites": [{ "host": "github.com", "seconds": 60 }, { "host": "a.com", "seconds": 10 }],
            "pages": [{ "host": "github.com", "url": "https://github.com/a", "title": "a", "seconds": 60 }],
        })
    );
}

#[test]
fn days_are_bogotas_and_seconds_add_before_they_are_cut() {
    let (start, end) = period_of(day(ON));
    assert_eq!(start, UNIX_EPOCH + Duration::from_secs(1_793_250_000)); // 2026-10-29T05:00:00Z
    assert_eq!(end.duration_since(start).unwrap().as_secs(), 86_400);
    for on in [ON, "2026-10-30"] {
        let across = vec![at(86_340.0, 120.0, app("Code.exe"))];
        let apps = &summary_of(on, across, "")["apps"];
        assert_eq!(*apps, json!([{ "app": "Code.exe", "seconds": 60 }]));
    }

    let pieces = (0..3).map(|i| at(i as f64, 0.6, tab("", "https://a.com/")));
    let sites = &summary_of(ON, pieces.collect(), "")["sites"];
    assert_eq!(*sites, json!([{ "host": "a.com", "seconds": 1 }]));
    // Overlapping events: the day is scaled down to 24 h.
    let events = vec![
        at(0.0, 60_000.0, app("a.exe")),
        at(0.0, 40_000.0, app("b.exe")),
    ];
    let apps = &summary_of(ON, events, "")["apps"];
    assert_eq!(
        *apps,
        json!([{ "app": "a.exe", "seconds": 51_840 }, { "app": "b.exe", "seconds": 34_560 }])
    );
}
