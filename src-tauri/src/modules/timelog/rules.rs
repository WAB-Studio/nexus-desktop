//! TimeLog privacy rules (RF-22, RNF-09), ported from `timelog-sync` (`timelog.py`, `address_bar.py`,
//! `browser_history.py`). The tracker applies them at capture, before anything is stored.

use std::path::Path;
use std::sync::{LazyLock, Mutex, PoisonError};

use regex::Regex;
use url::Url;

use crate::modules::rules_file;

/// The shipped exclusion list; the person's editable copy lives in the app's config folder.
pub const DEFAULT_EXCLUSIONS: &str = include_str!("../../../../rules/timelog/exclude.txt");
pub const MAX_TITLE: usize = 300;
const MAX_URL: usize = 500;

/// Windows, macOS and Linux process names of the browsers whose address bar or history is read.
const BROWSERS: &[&str] = &[
    "chrome.exe",
    "msedge.exe",
    "firefox.exe",
    "brave.exe",
    "opera.exe",
    "vivaldi.exe",
    "arc.exe",
    "chromium.exe",
    "Google Chrome",
    "Microsoft Edge",
    "Firefox",
    "Brave Browser",
    "Opera",
    "Vivaldi",
    "Arc",
    "Safari",
    "google-chrome",
    "chromium",
    "brave-browser",
    "microsoft-edge",
    "vivaldi-stable",
];

fn regex(pattern: &str) -> Regex {
    Regex::new(pattern).expect("valid pattern")
}

/// A window title, or a browser button, naming a private window.
static PRIVATE: LazyLock<Regex> = LazyLock::new(|| {
    regex(
        r"(?i)inc[oó]gnito|inprivate|private browsing|private window|navegaci[oó]n privada|ventana privada|modo privado|\(private\)|private tab|tor window",
    )
});
/// What TimeLog accepts as a site: a hostname, never anything that could carry a path or a query.
static HOST: LazyLock<Regex> = LazyLock::new(|| regex(r"^[a-z0-9]([a-z0-9.-]{0,118}[a-z0-9])?$"));
static IP_ADDRESS: LazyLock<Regex> =
    LazyLock::new(|| regex(r"^\d{1,3}(\.\d{1,3}){3}(:\d+)?(/.*)?$"));
const DASH: &str = r"\s[-–—]\s";
/// «Title - Google Chrome», «Title — Mozilla Firefox».
static SUFFIX: LazyLock<Regex> = LazyLock::new(|| {
    regex(&format!(
        r"(?i){DASH}(?:Google Chrome|Mozilla Firefox|Microsoft\W*Edge|Brave|Opera|Vivaldi|Chromium|Firefox|Arc)$"
    ))
});
/// Edge adds the profile: «Title - Personal - Microsoft Edge».
static PROFILE_SUFFIX: LazyLock<Regex> =
    LazyLock::new(|| regex(&format!(r"(?i){DASH}[^-–—]+{DASH}Microsoft\W*Edge$")));
/// Chromium names the profile after the browser when there are several: «Title - Google Chrome - Wilson».
static TRAILING_PROFILE: LazyLock<Regex> = LazyLock::new(|| {
    regex(&format!(
        r"(?i){DASH}(?:Google Chrome|Brave|Vivaldi|Chromium|Opera){DASH}[^-–—]+$"
    ))
});
static MORE_PAGES: LazyLock<Regex> = LazyLock::new(|| regex(r"(?i)\s+and \d+ more pages?$"));

/// Hosts (with their subdomains) and apps that are never recorded.
#[derive(Debug, Clone, PartialEq)]
pub struct Exclusions(Vec<String>);

impl Exclusions {
    /// One entry per line; `#` starts a comment line.
    pub fn parse(text: &str) -> Self {
        Self(
            text.lines()
                .map(str::trim)
                .filter(|line| !line.is_empty() && !line.starts_with('#'))
                .map(str::to_lowercase)
                .collect(),
        )
    }

    /// The person's copy at `path`, created from the default the first time. Unreadable (locked) → the last list
    /// read, so the person's own exclusions keep applying (RNF-09); the default only if none was read yet.
    pub fn load(path: &Path) -> Self {
        static LAST: Mutex<Option<Exclusions>> = Mutex::new(None);
        let mut last = LAST.lock().unwrap_or_else(PoisonError::into_inner);
        match rules_file::read(path, DEFAULT_EXCLUSIONS) {
            Some(text) => last.insert(Self::parse(&text)).clone(),
            None => last
                .clone()
                .unwrap_or_else(|| Self::parse(DEFAULT_EXCLUSIONS)),
        }
    }

    /// A hostname matches an entry as itself or a subdomain; an app by process name, `.exe` or not.
    pub fn matches(&self, name: &str) -> bool {
        let name = name.to_lowercase();
        self.0.iter().any(|entry| {
            name == *entry || name.ends_with(&format!(".{entry}")) || bare(&name) == bare(entry)
        })
    }
}

fn bare(app: &str) -> String {
    let app = app.to_lowercase();
    app.strip_suffix(".exe").map(str::to_string).unwrap_or(app)
}

pub fn is_browser(app: &str) -> bool {
    let app = bare(app);
    BROWSERS.iter().any(|name| bare(name) == app)
}

pub fn is_private(text: &str) -> bool {
    PRIVATE.is_match(text)
}

/// Edge writes a zero-width space in its title; these invisible format characters never compare.
pub fn strip_invisible(text: &str) -> String {
    text.chars()
        .filter(|c| {
            !matches!(c, '\u{00AD}' | '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}'
                | '\u{2060}'..='\u{2064}' | '\u{2066}'..='\u{2069}' | '\u{FEFF}')
        })
        .collect()
}

/// TimeLog refuses a control character in a name.
pub fn printable(text: &str, limit: usize) -> String {
    let kept: String = strip_invisible(text)
        .chars()
        .filter(|c| !c.is_control())
        .collect();
    kept.trim().chars().take(limit).collect()
}

/// The page titles a browser window title can stand for, most likely first. Empty when it names no browser.
pub fn page_titles(window_title: &str) -> Vec<String> {
    let title = strip_invisible(window_title);
    let title = title.trim();
    let mut found: Vec<String> = Vec::new();
    for pattern in [&*SUFFIX, &*PROFILE_SUFFIX, &*TRAILING_PROFILE] {
        if let Some(found_at) = pattern.find(title) {
            let stripped = title[..found_at.start()].trim();
            for candidate in [
                stripped.to_string(),
                MORE_PAGES.replace(stripped, "").into(),
            ] {
                if !candidate.is_empty() && !found.contains(&candidate) {
                    found.push(candidate);
                }
            }
        }
    }
    found
}

/// What an address bar shows as an http(s) address: a missing scheme is added (https; http for localhost and
/// IPs). None for search text, internal pages («chrome://», «about:») and anything that is not a site.
pub fn normalize_address(text: &str) -> Option<String> {
    let value = text.trim().replace('\u{200B}', "");
    if value.is_empty() || value.contains(' ') || value.contains('\n') {
        return None;
    }
    let value = if value.contains("://") {
        value
    } else {
        const INTERNAL: [&str; 7] = [
            "about:",
            "chrome:",
            "edge:",
            "file:",
            "view-source:",
            "data:",
            "javascript:",
        ];
        if INTERNAL.iter().any(|prefix| value.starts_with(prefix)) {
            return None;
        }
        let head = value.split(['/', ':']).next().unwrap_or("").to_lowercase();
        let local =
            head == "localhost" || head.ends_with(".localhost") || IP_ADDRESS.is_match(&value);
        if !head.contains('.') && head != "localhost" {
            return None;
        }
        format!("{}{value}", if local { "http://" } else { "https://" })
    };
    host_of(&value).map(|_| value)
}

/// The hostname of a web address, lower-cased and without «www.»; None for anything that is not a site.
pub fn host_of(url: &str) -> Option<String> {
    let parsed = Url::parse(url.trim()).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    let host = parsed.host_str()?.to_lowercase();
    let host = host.trim_end_matches('.');
    let host = host.strip_prefix("www.").unwrap_or(host);
    HOST.is_match(host).then(|| host.to_string())
}

/// (hostname, address) of a web page: its URL without credentials, query and fragment.
pub fn page_of(url: &str) -> Option<(String, String)> {
    let host = host_of(url)?;
    let parsed = Url::parse(url.trim()).ok()?;
    let port = parsed.port().map(|p| format!(":{p}")).unwrap_or_default();
    let address = format!("{}://{host}{port}{}", parsed.scheme(), parsed.path());
    (address.len() <= MAX_URL && !address.chars().any(char::is_control)).then_some((host, address))
}

/// The title kept for a window that is not a browser's. A title naming a private window is dropped (the app's
/// time stays). Claude Code's terminal title carries a summary of the conversation, and a terminal's title the
/// command it runs (cmd.exe shows the whole command line), so neither is ever kept: Claude Code becomes
/// «Claude Code» and any other terminal title is dropped.
pub fn window_title(app: &str, title: &str) -> String {
    if is_private(title) {
        return String::new();
    }
    // Claude Code titles its terminal «✳ <topic>» when idle and a Braille spinner while working; an elevated
    // Windows Terminal puts «Administrator: » before it.
    if title
        .chars()
        .any(|c| c == '✳' || ('\u{2800}'..='\u{28FF}').contains(&c))
    {
        return CLAUDE_CODE.into();
    }
    // The summary applies this again to what capture already kept, «Claude Code» included.
    if is_terminal(app) && title != CLAUDE_CODE {
        return String::new();
    }
    printable(title, MAX_TITLE)
}

const CLAUDE_CODE: &str = "Claude Code";

/// Windows' terminals and shells, whose window title is whatever runs in them.
const TERMINALS: &[&str] = &[
    "windowsterminal",
    "openconsole",
    "conhost",
    "cmd",
    "powershell",
    "pwsh",
    "powershell_ise",
    "wsl",
    "wslhost",
    "bash",
    "mintty",
    "alacritty",
    "wezterm-gui",
    "hyper",
    "tabby",
    "warp",
    "kitty",
    "putty",
    "mobaxterm",
];

fn is_terminal(app: &str) -> bool {
    TERMINALS.contains(&bare(app).as_str())
}
