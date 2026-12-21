//! Test plan, flow 5 (RF-75): a Chrome tab's audio, as the extension's connection hands it over, is a recording's
//! "others": two tabs are two meetings that never hear each other, a tab that closes ends its channel, and Stop in
//! Nexus releases the tab so its connection closes. Only the extension's origin may connect.

use std::path::Path;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use nexus_lib::modules::meetings::detect::MeetingApp;
use nexus_lib::modules::meetings::recorder::Channel;
use nexus_lib::modules::meetings::service::Meetings;
use nexus_lib::modules::meetings::sources::{Others, Tab};
use nexus_lib::modules::meetings::state::MeetingState;
use nexus_lib::modules::meetings::tab_link::{EXTENSION_ORIGIN, allowed};
use nexus_lib::modules::meetings::tabs::Tabs;
use nexus_lib::ports::PortError;
use nexus_lib::ports::audio::{AudioCapture, AudioSource, AudioStream};
use uuid::Uuid;

/// What a tab sends at once: 0.1 s.
const BLOCK: usize = 1600;

/// Underneath the tabs: no device at all (the meetings record no microphone).
struct NoDevice;

impl AudioCapture for NoDevice {
    fn open(&self, _source: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        Err(PortError::Failed("no device".into()))
    }
}

fn until(what: &str, done: impl Fn() -> bool) {
    let start = Instant::now();
    while !done() {
        assert!(start.elapsed() < Duration::from_secs(10), "{what}");
        thread::sleep(Duration::from_millis(10));
    }
}

/// The samples of the "others" channel's first chunk; nothing while it is being written.
fn others(dir: &Path) -> Vec<i16> {
    hound::WavReader::open(dir.join("app-0000.wav"))
        .and_then(|reader| reader.into_samples::<i16>().collect())
        .unwrap_or_default()
}

fn app_now(meetings: &Meetings, id: Uuid) -> nexus_lib::modules::meetings::recorder::ChannelNow {
    match &meetings
        .sessions()
        .iter()
        .find(|s| s.id == id)
        .unwrap()
        .state
    {
        MeetingState::Recording(r) => r.now(Channel::App),
        _ => panic!("recording"),
    }
}

#[test]
fn two_tabs_record_apart() {
    let root = std::env::temp_dir().join(format!("nexus-meetings-{}", Uuid::new_v4()));
    let tabs = Tabs::new(Arc::new(NoDevice));
    let mut meetings = Meetings::new(root.clone(), tabs.clone(), crate::common::temp_store());
    let tab = |id, name: &str| {
        Others::Tab(Tab {
            id,
            name: name.into(),
            app: MeetingApp::of_site("https://meet.google.com/abc-defg-hij"),
        })
    };

    let (first_tab, first) = tabs.connect();
    let (second_tab, second) = tabs.connect();
    let a = meetings.start(tab(first_tab, "Meet - abc"), None).unwrap();
    let b = meetings.start(tab(second_tab, "Meet - xyz"), None).unwrap();
    assert_ne!(a, b);
    assert_eq!(meetings.sessions()[0].app, MeetingApp::Meet);

    first.push(&[1000; BLOCK]);
    second.push(&[2000; BLOCK]);
    for (id, mine, theirs) in [(a, 1000, 2000), (b, 2000, 1000)] {
        let dir = root.join(id.to_string());
        until("the tab's audio is written", || {
            others(&dir).iter().filter(|&&s| s == mine).count() == BLOCK
        });
        assert!(!others(&dir).contains(&theirs), "never the other tab");
    }

    // The tab closes: its meeting's channel ends.
    drop(first);
    until("the closed tab's channel ends", || {
        app_now(&meetings, a).stopped_at_ms.is_some()
    });

    // Stop in Nexus: the tab is released, so its connection closes.
    assert!(!second.released());
    meetings.stop(b).unwrap();
    assert!(second.released());
    meetings.stop(a).unwrap();

    assert!(allowed(Some("127.0.0.1:47616"), Some(EXTENSION_ORIGIN)));
    assert!(!allowed(
        Some("127.0.0.1:47616"),
        Some("https://meet.google.com")
    ));
    assert!(!allowed(Some("127.0.0.1:47616"), None));
    assert!(!allowed(
        Some("attacker.example:47616"),
        Some(EXTENSION_ORIGIN)
    ));
    let _ = std::fs::remove_dir_all(root);
}
