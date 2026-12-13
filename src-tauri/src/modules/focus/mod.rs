//! Focus mode (RF-59): a switch that, while on, closes games as they start and keeps the browsers off
//! time-wasting websites. Not an app: no view and no switch in Settings › Apps, only its bar action.
//!
//! Websites are blocked through the person's proxy settings, not the browsers' `URLBlocklist` policy: Windows
//! lets only an administrator write `HKCU\Software\Policies`, and Nexus installs without one. Nexus serves a PAC
//! script on 127.0.0.1 that sends the blocked domains to a port of Nexus's own, which refuses every request and
//! tells the person which site it blocked (a browser shows its own error for a proxy's answer to HTTPS, never a page
//! of Nexus's); Chrome, Edge, Brave and Firefox (on its default "use system proxy") all follow it. With Nexus closed
//! the script can't be fetched and the browsers go direct, so nothing stays blocked behind its back.

pub mod runtime;
pub mod suggestions;

use std::collections::HashSet;

use serde_json::json;

use crate::core::module::{ActionSpec, ModuleSpec, ModuleView};
use crate::core::settings::FocusSettings;
use crate::ports::PortError;
use crate::ports::focus::{AutoProxy, Processes};

pub const ID: &str = "focus";

/// The path of Nexus's PAC: an address with it on 127.0.0.1 is Nexus's own, whatever its port.
pub const PAC_PATH: &str = "/nexus-focus.pac";

const RULES: &str = "Focus mode («modo enfoque») blocks games and time-wasting websites. Use `focus.set` with \
`on: true` to turn it on («modo enfoque on», «activa el modo enfoque», «quiero concentrarme») and `on: false` \
to turn it off («modo enfoque off», «quita el modo enfoque»).";

pub fn spec() -> ModuleSpec {
    ModuleSpec {
        id: ID,
        actions: vec![ActionSpec {
            name: "set",
            schema: json!({
                "type": "object",
                "description": "Turn Nexus's Focus mode on or off.",
                "properties": { "on": { "type": "boolean", "description": "true turns it on, false off" } },
                "required": ["on"],
                "additionalProperties": false,
            }),
        }],
        rules: RULES.to_string(),
        view: ModuleView::None,
        enabled_by_default: true,
        check: None,
    }
}

/// The game `path` belongs to, named for the toast: the folder right after the matching piece of a path
/// (`\Riot Games\VALORANT\…` is «VALORANT»), else the executable's name. ASCII case only, so byte positions
/// in the lowered path are the original's.
pub fn game_of(path: &str, games: &[String]) -> Option<String> {
    let lower = path.to_ascii_lowercase();
    let file = path.rsplit('\\').next().unwrap_or(path);
    games.iter().find_map(|entry| {
        let entry = entry.trim().to_ascii_lowercase();
        if entry.is_empty() {
            None
        } else if entry.contains('\\') {
            let after = lower.find(&entry)? + entry.len();
            let rest = path.get(after..).unwrap_or_default();
            let folder = rest.trim_start_matches('\\').split('\\').next();
            Some(stem(folder.filter(|f| !f.is_empty()).unwrap_or(file)))
        } else {
            file.eq_ignore_ascii_case(&entry).then(|| stem(file))
        }
    })
}

fn stem(name: &str) -> String {
    let cut = name.len().saturating_sub(4);
    match name.get(cut..) {
        Some(end) if end.eq_ignore_ascii_case(".exe") => name[..cut].to_string(),
        _ => name.to_string(),
    }
}

/// Watches for games while Focus mode is on.
#[derive(Default)]
pub struct GameGuard {
    seen: HashSet<u32>,
}

impl GameGuard {
    /// One look at the processes: each one not seen before that is a game is closed, and the names closed are
    /// returned, each once. Off, it forgets what it saw, so turning on again checks everything running.
    pub fn tick(&mut self, processes: &dyn Processes, focus: &FocusSettings) -> Vec<String> {
        if !focus.on {
            self.seen.clear();
            return Vec::new();
        }
        let pids: HashSet<u32> = match processes.pids() {
            Ok(pids) => pids.into_iter().collect(),
            Err(e) => {
                log::warn!("focus: processes not listed: {e}");
                return Vec::new();
            }
        };
        let mut closed = Vec::new();
        for &pid in pids.difference(&self.seen) {
            let Some(game) = processes.path(pid).and_then(|p| game_of(&p, &focus.games)) else {
                continue;
            };
            match processes.kill(pid) {
                Ok(()) if !closed.contains(&game) => closed.push(game),
                Ok(()) => {}
                Err(e) => log::warn!("focus: a game was not closed: {e}"),
            }
        }
        self.seen = pids;
        closed
    }

    /// The game list changed: everything running is checked again.
    pub fn reset(&mut self) {
        self.seen.clear();
    }
}

pub fn is_nexus_pac(url: &str) -> bool {
    url.starts_with("http://127.0.0.1:") && url.contains(PAC_PATH)
}

/// On: Nexus's PAC goes in, unless the person has a proxy of their own, which is never replaced. Returns whether
/// the websites are blocked.
pub fn block_sites(proxy: &dyn AutoProxy, pac: &str) -> Result<bool, PortError> {
    let now = proxy.read()?;
    if now.manual || now.pac.as_deref().is_some_and(|p| !is_nexus_pac(p)) {
        return Ok(false);
    }
    if now.pac.as_deref() != Some(pac) {
        proxy.set_pac(Some(pac))?;
    }
    Ok(true)
}

/// Off: the PAC goes away only while it is still Nexus's; a proxy the person set meanwhile stays.
pub fn unblock_sites(proxy: &dyn AutoProxy) -> Result<(), PortError> {
    if proxy.read()?.pac.as_deref().is_some_and(is_nexus_pac) {
        proxy.set_pac(None)?;
    }
    Ok(())
}

/// A website as typed (`https://www.TikTok.com/foryou`) as the domain blocked (`tiktok.com`).
pub fn domain_of(entry: &str) -> Option<String> {
    let entry = entry.trim().to_ascii_lowercase();
    let entry = entry
        .split_once("://")
        .map_or(entry.as_str(), |(_, rest)| rest);
    let host = entry
        .split(['/', '?', '#', ':'])
        .next()?
        .trim_end_matches('.');
    let host = host.strip_prefix("www.").unwrap_or(host);
    let valid = host.contains('.')
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
    valid.then(|| host.to_string())
}

/// The listed site a request to Nexus's blocking port asked for: its first line, `CONNECT www.tiktok.com:443 …` for
/// HTTPS or `GET http://tiktok.com/ …`, matched to the site or a subdomain of it.
pub fn blocked_site(request: &[u8], sites: &[String]) -> Option<String> {
    let line = String::from_utf8_lossy(request);
    let host = domain_of(line.lines().next()?.split_whitespace().nth(1)?)?;
    sites
        .iter()
        .map(String::as_str)
        .filter_map(domain_of)
        .find(|site| host == *site || host.ends_with(&format!(".{site}")))
}

/// The PAC the browsers fetch: each blocked domain and its subdomains go to Nexus's blocking port (`gate`), so the
/// page can't load; the rest go direct. Only the host is matched: browsers hide an HTTPS page's path from a PAC.
pub fn pac_script(sites: &[String], gate: u16) -> String {
    let blocked: Vec<String> = sites
        .iter()
        .map(String::as_str)
        .filter_map(domain_of)
        .collect();
    let list = serde_json::to_string(&blocked).expect("strings always serialize");
    format!(
        "var blocked = {list};\n\
         function FindProxyForURL(url, host) {{\n\
         \x20 host = host.toLowerCase();\n\
         \x20 for (var i = 0; i < blocked.length; i++) {{\n\
         \x20   if (host == blocked[i] || dnsDomainIs(host, \".\" + blocked[i])) return \"PROXY 127.0.0.1:{gate}\";\n\
         \x20 }}\n\
         \x20 return \"DIRECT\";\n\
         }}\n"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ports::focus::ProxyState;
    use crate::testing::focus::{FakeProcesses, FakeProxy};

    const VALORANT: &str = r"C:\Riot Games\VALORANT\live\VALORANT.exe";

    fn focus(on: bool) -> FocusSettings {
        FocusSettings {
            on,
            ..FocusSettings::default()
        }
    }

    #[test]
    fn a_game_is_closed_while_on_and_left_alone_while_off() {
        let processes = FakeProcesses::new(&[(7, r"C:\Windows\explorer.exe"), (9, VALORANT)]);
        let mut guard = GameGuard::default();

        assert!(guard.tick(&processes, &focus(false)).is_empty());
        assert!(processes.killed().is_empty());

        assert_eq!(guard.tick(&processes, &focus(true)), ["VALORANT"]);
        assert_eq!(processes.killed(), [9]);
        // Seen once, not closed again on the next look.
        assert!(guard.tick(&processes, &focus(true)).is_empty());
        assert_eq!(processes.killed(), [9]);
    }

    #[test]
    fn a_request_to_the_blocking_port_names_its_listed_site() {
        let sites = vec!["tiktok.com".to_string(), "x.com".to_string()];
        let site = |line: &str| blocked_site(line.as_bytes(), &sites);
        assert_eq!(
            site("CONNECT www.tiktok.com:443 HTTP/1.1\r\nHost: www.tiktok.com:443\r\n\r\n")
                .as_deref(),
            Some("tiktok.com")
        );
        assert_eq!(
            site("GET http://x.com/home HTTP/1.1\r\n").as_deref(),
            Some("x.com")
        );
        // Not a subdomain, nor a request at all.
        assert_eq!(site("CONNECT notx.com:443 HTTP/1.1\r\n"), None);
        assert_eq!(site(""), None);
        assert!(pac_script(&sites, 5123).contains("PROXY 127.0.0.1:5123"));
    }

    #[test]
    fn turning_off_removes_only_nexus_own_blocking() {
        let ours = "http://127.0.0.1:5000/nexus-focus.pac?v=1";
        let proxy = FakeProxy::default();
        assert!(block_sites(&proxy, ours).unwrap());
        assert_eq!(proxy.state().pac.as_deref(), Some(ours));
        unblock_sites(&proxy).unwrap();
        assert_eq!(proxy.state(), ProxyState::default());

        // The person's own proxy is neither replaced on nor removed off.
        let theirs = ProxyState {
            pac: Some("http://proxy.example/wpad.dat".into()),
            manual: false,
        };
        let proxy = FakeProxy::with(theirs.clone());
        assert!(!block_sites(&proxy, ours).unwrap());
        unblock_sites(&proxy).unwrap();
        assert_eq!(proxy.state(), theirs);
    }
}
