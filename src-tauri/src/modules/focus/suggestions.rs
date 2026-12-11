//! Focus mode's «Sugerencias» (RF-59): the sites the person spent most time on lately, from the events TimeLog's
//! tracker already keeps on this PC. Only hosts, never a path or a query; private and excluded pages never reach
//! the events (RF-22), and the exclusion list is applied again here as in the daily summary. The person picks
//! what to block: nothing is added by itself.

use std::collections::HashMap;
use std::time::{Duration, SystemTime};

use serde::Serialize;

use crate::modules::timelog::event::{Activity, ActivityEvent};
use crate::modules::timelog::rules::{self, Exclusions};

/// How far back the suggestions look.
pub const SPAN: Duration = Duration::from_secs(14 * 86_400);
const MAX: usize = 30;

/// Well-known social, video, streaming, game and news sites, flagged as likely distractions. A built-in list, not
/// Claude. YouTube is left out on purpose: the person listens to music on it.
const DISTRACTIONS: &[&str] = &[
    // Social
    "tiktok.com",
    "instagram.com",
    "facebook.com",
    "x.com",
    "twitter.com",
    "reddit.com",
    "threads.net",
    "snapchat.com",
    "pinterest.com",
    "tumblr.com",
    "9gag.com",
    // Video and streaming
    "twitch.tv",
    "kick.com",
    "netflix.com",
    "primevideo.com",
    "disneyplus.com",
    "max.com",
    "crunchyroll.com",
    "vimeo.com",
    "dailymotion.com",
    // Games
    "steampowered.com",
    "steamcommunity.com",
    "epicgames.com",
    "roblox.com",
    "chess.com",
    "lichess.org",
    "poki.com",
    "itch.io",
    // News
    "news.google.com",
    "cnn.com",
    "bbc.com",
    "nytimes.com",
    "theguardian.com",
    "elpais.com",
    "infobae.com",
    "eltiempo.com",
    "elespectador.com",
    "semana.com",
];

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    pub domain: String,
    pub seconds: u64,
    pub distraction: bool,
}

fn is_distraction(host: &str) -> bool {
    DISTRACTIONS
        .iter()
        .any(|d| host == *d || host.ends_with(&format!(".{d}")))
}

/// The time on each site since `since`, most first.
pub fn suggest(events: &[ActivityEvent], since: SystemTime, skip: &Exclusions) -> Vec<Suggestion> {
    let mut time: HashMap<String, Duration> = HashMap::new();
    for event in events {
        let Activity::Window {
            app,
            url: Some(url),
            ..
        } = &event.activity
        else {
            continue;
        };
        let Some(host) = rules::host_of(url) else {
            continue;
        };
        if skip.matches(app) || skip.matches(&host) {
            continue;
        }
        if let Ok(span) = event.end.duration_since(event.start.max(since)) {
            *time.entry(host).or_default() += span;
        }
    }
    let mut list: Vec<Suggestion> = time
        .into_iter()
        .filter(|(_, span)| span.as_secs() > 0)
        .map(|(domain, span)| Suggestion {
            distraction: is_distraction(&domain),
            seconds: span.as_secs(),
            domain,
        })
        .collect();
    list.sort_by(|a, b| b.seconds.cmp(&a.seconds).then(a.domain.cmp(&b.domain)));
    list.truncate(MAX);
    list
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn visit(start: u64, seconds: u64, url: &str) -> ActivityEvent {
        let start = SystemTime::UNIX_EPOCH + Duration::from_secs(start);
        ActivityEvent {
            id: Uuid::new_v4(),
            start,
            end: start + Duration::from_secs(seconds),
            activity: Activity::Window {
                app: "chrome.exe".into(),
                title: String::new(),
                url: Some(url.into()),
            },
        }
    }

    #[test]
    fn suggestions_add_up_by_domain_and_sort_by_time() {
        let events = [
            visit(100, 60, "https://www.reddit.com/r/rust"),
            visit(200, 600, "https://docs.rs/serde"),
            visit(900, 120, "https://reddit.com/r/games"),
            visit(1_100, 30, "https://www.youtube.com/watch"),
        ];
        let found = suggest(&events, SystemTime::UNIX_EPOCH, &Exclusions::parse(""));
        let summary: Vec<_> = found
            .iter()
            .map(|s| (s.domain.as_str(), s.seconds, s.distraction))
            .collect();
        assert_eq!(
            summary,
            [
                ("docs.rs", 600, false),
                ("reddit.com", 180, true),
                ("youtube.com", 30, false),
            ]
        );
    }
}
