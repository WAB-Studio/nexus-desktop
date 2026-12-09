//! Test plan, flow 4: samples → events → daily summary, with private windows and the exclusion list left out
//! and URL queries stripped, and the upload body in the uploader's contract. The cases are ported from
//! `timelog-sync`'s tests (`test_address_bar.py`, `test_browser_history.py`, `test_timelog.py`).

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::NaiveDate;
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::modules::timelog::event::{Activity, ActivityEvent};
use nexus_lib::modules::timelog::rules::{DEFAULT_EXCLUSIONS, Exclusions};
use nexus_lib::modules::timelog::summary::{self, period_of};
use nexus_lib::modules::timelog::tracker::{Sources, Tracker};
use nexus_lib::modules::timelog::upload;
use nexus_lib::ports::activity::{
    ActivityStore, AddressBar, AddressBarReader, BrowserHistory, ForegroundWatcher,
    ForegroundWindow,
};
use nexus_lib::ports::{PortError, SecretStore};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use uuid::Uuid;

#[derive(Default)]
struct FakeSecrets(Mutex<HashMap<String, String>>);

impl SecretStore for FakeSecrets {
    fn get(&self, key: &str) -> Result<Option<String>, PortError> {
        Ok(self.0.lock().unwrap().get(key).cloned())
    }
    fn set(&self, key: &str, value: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().insert(key.into(), value.into());
        Ok(())
    }
    fn delete(&self, key: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().remove(key);
        Ok(())
    }
}

/// A fresh encrypted store in a temp folder.
fn store() -> Arc<SqlCipherStore> {
    let dir = std::env::temp_dir().join(format!("nexus-timelog-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let store = SqlCipherStore::open(&dir.join("nexus.db"), &FakeSecrets::default());
    Arc::new(store.unwrap())
}

/// What the fake OS shows: the window in front, its address bar and the idle time.
#[derive(Default)]
struct Screen {
    app: String,
    title: String,
    bar: Option<AddressBar>,
    bar_fails: bool,
    idle: Duration,
}

struct Watcher(Rc<RefCell<Screen>>);

impl ForegroundWatcher for Watcher {
    fn foreground(&self) -> Result<Option<ForegroundWindow>, PortError> {
        let screen = self.0.borrow();
        Ok(Some(ForegroundWindow {
            handle: 1,
            app: screen.app.clone(),
            title: screen.title.clone(),
        }))
    }

    fn idle(&self) -> Result<Duration, PortError> {
        Ok(self.0.borrow().idle)
    }
}

struct Bar(Rc<RefCell<Screen>>);

impl AddressBarReader for Bar {
    fn read(&self, _: &ForegroundWindow) -> Result<Option<AddressBar>, PortError> {
        let screen = self.0.borrow();
        if screen.bar_fails {
            return Err(PortError::Failed("no UI Automation".into()));
        }
        Ok(screen.bar.clone())
    }
}

/// (page title, address) pairs, as the browsers' history would give them.
struct History(Vec<(&'static str, &'static str)>);

impl BrowserHistory for History {
    fn find(&self, page_title: &str, _: SystemTime) -> Option<String> {
        let found = self.0.iter().find(|(title, _)| *title == page_title);
        found.map(|(_, url)| url.to_string())
    }
}

/// 2026-10-30 10:00 in Bogotá.
const T0: Duration = Duration::from_secs(1_793_372_400);
const STEP: Duration = Duration::from_secs(5);

struct Run {
    screen: Rc<RefCell<Screen>>,
    tracker: Tracker,
    store: Arc<SqlCipherStore>,
    now: SystemTime,
}

impl Run {
    fn new(history: &[(&'static str, &'static str)]) -> Self {
        let screen = Rc::new(RefCell::new(Screen::default()));
        let store = store();
        let sources = Sources {
            watcher: Box::new(Watcher(screen.clone())),
            bar: Box::new(Bar(screen.clone())),
            history: Box::new(History(history.to_vec())),
        };
        let tracker = Tracker::new(
            sources,
            Exclusions::parse(DEFAULT_EXCLUSIONS),
            store.clone(),
        );
        Self {
            screen,
            tracker,
            store,
            now: UNIX_EPOCH + T0,
        }
    }

    /// Puts a window in front; `bar` is what its address bar reads, if it has one.
    fn show(&mut self, app: &str, title: &str, bar: Option<&str>) -> &mut Self {
        let mut screen = self.screen.borrow_mut();
        screen.app = app.into();
        screen.title = title.into();
        screen.bar = bar.map(|text| AddressBar {
            text: text.into(),
            editing: false,
            private: false,
        });
        drop(screen);
        self
    }

    fn ticks(&mut self, count: u32) -> &mut Self {
        for _ in 0..count {
            self.tracker.tick(self.now);
            self.now += STEP;
        }
        self
    }

    fn events(&self) -> Vec<ActivityEvent> {
        self.store.between(UNIX_EPOCH, self.now + T0).unwrap()
    }

    fn activities(&self) -> Vec<Activity> {
        self.events().into_iter().map(|e| e.activity).collect()
    }
}

fn window(app: &str, title: &str, url: Option<&str>) -> Activity {
    Activity::Window {
        app: app.into(),
        title: title.into(),
        url: url.map(str::to_string),
    }
}

fn seconds(event: &ActivityEvent) -> u64 {
    event.end.duration_since(event.start).unwrap().as_secs()
}

#[test]
fn equal_samples_merge_and_a_change_or_a_gap_starts_a_new_event() {
    let mut run = Run::new(&[]);
    run.show("Code.exe", "main.rs - nexus - Visual Studio Code", None)
        .ticks(3);
    run.show("Slack.exe", "general | Slack", None).ticks(1);
    // The PC slept for an hour: that hour is not time on Slack.
    run.now += Duration::from_secs(3600);
    run.ticks(1);

    let events = run.events();
    assert_eq!(events.iter().map(seconds).collect::<Vec<_>>(), [15, 5, 5]);
    assert_eq!(events[0].end, events[1].start);
    assert_eq!(
        events[0].activity,
        window("Code.exe", "main.rs - nexus - Visual Studio Code", None)
    );
    assert_eq!(
        events[2].activity,
        window("Slack.exe", "general | Slack", None)
    );
}

#[test]
fn a_page_keeps_its_address_without_query_and_its_title_without_the_browser() {
    let mut run = Run::new(&[]);
    run.show(
        "chrome.exe",
        "Repo - Google Chrome",
        Some("github.com/a?token=SECRET#x"),
    )
    .ticks(1);
    run.show(
        "msedge.exe",
        "App - Microsoft\u{200b} Edge",
        Some("localhost:3000/x"),
    )
    .ticks(1);
    run.show(
        "chrome.exe",
        "Settings - Google Chrome",
        Some("chrome://settings"),
    )
    .ticks(1);

    assert_eq!(
        run.activities(),
        [
            window("chrome.exe", "Repo", Some("https://github.com/a")),
            window("msedge.exe", "App", Some("http://localhost:3000/x")),
            // An internal page is no site: only the browser's time is kept.
            window("chrome.exe", "", None),
        ]
    );
    assert!(!format!("{:?}", run.events()).contains("SECRET"));
}

#[test]
fn private_windows_count_nowhere() {
    let mut run = Run::new(&[("x", "https://h.com/y")]);
    for (app, title) in [
        ("chrome.exe", "x - Google Chrome (Incognito)"),
        ("chrome.exe", "Secreto - Google Chrome (Modo incógnito)"),
        ("msedge.exe", "x - Microsoft Edge InPrivate"),
        ("firefox.exe", "x - Mozilla Firefox (Private Browsing)"),
        ("firefox.exe", "Example — Mozilla Firefox Private Browsing"),
        ("brave.exe", "x - Brave (Private)"),
        ("vivaldi.exe", "x - Vivaldi (Private)"),
        ("chrome.exe", "Ventana de Incógnito"),
    ] {
        run.show(app, title, Some("a.com")).ticks(2);
    }
    // Chrome's incognito title doesn't say so; its address bar's toolbar does.
    run.show("chrome.exe", "x - Google Chrome", None);
    run.screen.borrow_mut().bar = Some(AddressBar {
        text: String::new(),
        editing: false,
        private: true,
    });
    run.ticks(2);
    assert_eq!(run.events(), []);

    // Outside a browser the app's time stays, never the title.
    run.show("WindowsTerminal.exe", "Incognito sketch", None)
        .ticks(1);
    assert_eq!(run.activities(), [window("WindowsTerminal.exe", "", None)]);
}

#[test]
fn the_exclusion_list_leaves_out_banks_and_password_managers() {
    let mut run = Run::new(&[]);
    for app in ["KeePassXC.exe", "1Password.exe", "Bitwarden.exe"] {
        run.show(app, "Vault", None).ticks(2);
    }
    assert_eq!(run.events(), []);
    for bar in [
        "www.bancolombia.com/personas",
        "sucursal.davivienda.com/x",
        "vault.bitwarden.com/#/vault",
    ] {
        run.show("chrome.exe", "Mis cuentas - Google Chrome", Some(bar))
            .ticks(1);
    }
    run.show(
        "chrome.exe",
        "Not a bank - Google Chrome",
        Some("notbancolombia.com/a"),
    )
    .ticks(1);

    assert_eq!(
        run.activities(),
        [
            window("chrome.exe", "", None),
            window(
                "chrome.exe",
                "Not a bank",
                Some("https://notbancolombia.com/a")
            ),
        ]
    );
    let saved = format!("{:?}", run.events());
    for secret in ["www.bancolombia", "davivienda", "vault", "Mis cuentas"] {
        assert!(!saved.contains(secret), "{secret}");
    }

    // The rules file replaces the default list.
    let own = Exclusions::parse("# mine\nMybank.com\n Foo.exe \n\n");
    assert!(own.matches("foo") && own.matches("FOO.EXE") && own.matches("app.mybank.com"));
    assert!(!own.matches("bancolombia.com"));
}

#[test]
fn without_the_address_bar_the_history_places_the_page() {
    let mut run = Run::new(&[
        ("shelf", "https://github.com/WAB-Studio/shelf?tab=x"),
        ("News", "https://news.example.com/today#top"),
        ("Mis cuentas", "https://www.bancolombia.com/personas"),
        ("Typed", "https://typed.example.com/"),
    ]);
    run.screen.borrow_mut().bar_fails = true;
    run.show("chrome.exe", "shelf - Google Chrome", None)
        .ticks(1);
    run.show(
        "msedge.exe",
        "News - Personal - Microsoft\u{200b} Edge",
        None,
    )
    .ticks(1);
    run.show("chrome.exe", "Mis cuentas - Google Chrome", None)
        .ticks(1);
    run.show("chrome.exe", "Unknown thing - Google Chrome", None)
        .ticks(1);
    // While the bar is being typed in, its text is not the page.
    run.screen.borrow_mut().bar_fails = false;
    run.show(
        "chrome.exe",
        "Typed - Google Chrome",
        Some("how to cook rice"),
    );
    run.screen.borrow_mut().bar.as_mut().unwrap().editing = true;
    run.ticks(1);

    assert_eq!(
        run.activities(),
        [
            window(
                "chrome.exe",
                "shelf",
                Some("https://github.com/WAB-Studio/shelf")
            ),
            window("msedge.exe", "News", Some("https://news.example.com/today")),
            // The bank and a title nothing places keep only the browser's time (one merged event).
            window("chrome.exe", "", None),
            window("chrome.exe", "Typed", Some("https://typed.example.com/")),
        ]
    );
}

#[test]
fn away_time_starts_at_the_last_input() {
    let mut run = Run::new(&[]);
    run.show("Code.exe", "a.py", None).ticks(60);
    run.screen.borrow_mut().idle = Duration::from_secs(200);
    run.ticks(2);
    run.screen.borrow_mut().idle = Duration::ZERO;
    run.ticks(1);

    let events = run.events();
    let activities: Vec<_> = events.iter().map(|e| e.activity.clone()).collect();
    assert_eq!(
        activities,
        [
            window("Code.exe", "a.py", None),
            Activity::Afk,
            window("Code.exe", "a.py", None)
        ]
    );
    // 60 samples cover 300 s; the last 200 s of them (minus one sample) were away.
    assert_eq!(seconds(&events[0]), 300 + 5 - 200);
    assert_eq!(events[0].end, events[1].start);
    assert_eq!(seconds(&events[1]), 200 + 5);
}

#[test]
fn claude_code_terminal_titles_are_never_kept() {
    let mut run = Run::new(&[]);
    run.show("WindowsTerminal.exe", "✳ Fix the bank login bug", None)
        .ticks(1);
    run.show("WindowsTerminal.exe", "⠐ Reading the secret notes", None)
        .ticks(1);
    assert_eq!(
        run.activities(),
        [window("WindowsTerminal.exe", "Claude Code", None)]
    );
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
    ];
    let summary = summary_of(ON, events, DEFAULT_EXCLUSIONS);
    assert_eq!(
        summary,
        json!({
            "day": "2026-10-29",
            "apps": [
                { "app": "chrome.exe", "seconds": 670 },
                { "app": "WindowsTerminal.exe", "seconds": 70 },
                { "app": "Code.exe", "seconds": 60 },
            ],
            "windows": [{ "app": "Code.exe", "title": "a.py", "seconds": 60 }],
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

fn upload_at<F>(
    store: &SqlCipherStore,
    now: SystemTime,
    send: impl FnOnce(Value) -> F,
) -> Result<usize, PortError>
where
    F: Future<Output = Result<(), PortError>>,
{
    let skip = Exclusions::parse(DEFAULT_EXCLUSIONS);
    block_on(upload::upload(store, &skip, "PC", now, send))
}

#[test]
fn captured_days_go_up_until_one_is_sent_after_it_ended() {
    let mut run = Run::new(&[]);
    run.show("Code.exe", "a.py", None).ticks(3);
    run.show(
        "chrome.exe",
        "Repo - Google Chrome",
        Some("github.com/a?q=SECRET"),
    )
    .ticks(2);
    run.show("chrome.exe", "x - Google Chrome (Incognito)", Some("a.com"))
        .ticks(2);
    let store = run.store.clone();
    let sent = RefCell::new(Vec::<Value>::new());
    let send = |body| {
        sent.borrow_mut().push(body);
        std::future::ready(Ok(()))
    };
    // During the day: today goes up, built from the events.
    assert_eq!(upload_at(&store, run.now, send).unwrap(), 1);
    let today = sent.borrow()[0]["days"][0].clone();
    assert_eq!(today["day"], "2026-10-30");
    assert_eq!(
        today["apps"],
        json!([{ "app": "Code.exe", "seconds": 15 }, { "app": "chrome.exe", "seconds": 10 }])
    );
    assert_eq!(today["pages"][0]["url"], "https://github.com/a");
    assert!(!sent.borrow()[0].to_string().contains("SECRET"));

    // Offline the next day: nothing is marked, so the day is tried again.
    let next_day = run.now + Duration::from_secs(86_400);
    let offline = |_| std::future::ready(Err(PortError::Unavailable("offline".into())));
    assert!(upload_at(&store, next_day, offline).is_err());
    assert_eq!(store.last_upload().unwrap(), Some(run.now));

    // Back online: the 30th goes up once more, whole; the 31st recorded nothing and is never sent.
    assert_eq!(upload_at(&store, next_day, send).unwrap(), 1);
    assert_eq!(sent.borrow()[1]["days"].as_array().unwrap().len(), 1);
    assert_eq!(sent.borrow()[1]["days"][0]["day"], "2026-10-30");
    assert_eq!(
        upload_at(&store, next_day + Duration::from_secs(3600), send).unwrap(),
        0
    );
    assert_eq!(sent.borrow().len(), 2);
}
