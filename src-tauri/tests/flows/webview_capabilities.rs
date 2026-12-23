//! RNF-08: the embedded websites reach no Tauri command, and Nexus's pages load nothing from the web.
//! Read from capabilities/*.json, so a capability added later can't quietly widen them.

use std::fs;
use std::path::Path;

use serde_json::Value;

/// Every capability, flattened from the one-per-file and `{ "capabilities": [...] }` files.
fn capabilities() -> Vec<Value> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities");
    let mut all = Vec::new();
    for entry in fs::read_dir(dir).unwrap() {
        let file: Value =
            serde_json::from_str(&fs::read_to_string(entry.unwrap().path()).unwrap()).unwrap();
        match file.get("capabilities") {
            Some(list) => all.extend(list.as_array().unwrap().iter().cloned()),
            None => all.push(file),
        }
    }
    all
}

fn labels<'a>(capability: &'a Value, key: &str) -> Vec<&'a str> {
    capability[key]
        .as_array()
        .map(|list| list.iter().map(|label| label.as_str().unwrap()).collect())
        .unwrap_or_default()
}

#[test]
fn no_website_has_a_capability() {
    let all = capabilities();
    for capability in &all {
        let id = capability["identifier"].as_str().unwrap();
        // The websites are child webviews of the window `main`: a capability naming that window reaches them all.
        assert!(
            !labels(capability, "windows").contains(&"main"),
            "{id} grants the main window's websites"
        );
        // Neither by its label nor by a pattern that takes it.
        for label in labels(capability, "windows")
            .into_iter()
            .chain(labels(capability, "webviews"))
        {
            assert!(
                !label.starts_with("web-") && !label.starts_with('*'),
                "{id} grants {label}"
            );
        }
        assert!(
            capability.get("remote").is_none(),
            "{id} grants a remote origin"
        );
        // No plugin's default set (opener, updater, dialog…) and no core set beyond events and window sizing.
        for permission in labels(capability, "permissions") {
            assert!(
                !permission.contains(':')
                    || permission.starts_with("core:event:allow-")
                    || permission.starts_with("core:window:allow-"),
                "{id} grants {permission}"
            );
        }
    }
    assert!(!all.is_empty());
}

/// Without one, Tauri refuses it to Nexus's own pages too. The build checks that what a capability allows is in `build.rs`.
#[test]
fn every_command_is_allowed_to_some_page() {
    let all = capabilities();
    let allowed: Vec<_> = all.iter().flat_map(|c| labels(c, "permissions")).collect();
    let lib = include_str!("../../src/lib.rs");
    let (_, handler) = lib.split_once("generate_handler![").unwrap();
    let (list, _) = handler.split_once(']').unwrap();
    let commands = list
        .lines()
        .filter_map(|line| line.trim().strip_prefix("commands::")?.strip_suffix(','))
        .map(|path| path.rsplit("::").next().unwrap().replace('_', "-"));
    let refused: Vec<_> = commands
        .filter(|name| !allowed.contains(&format!("allow-{name}").as_str()))
        .collect();
    assert_eq!(refused, [""; 0]);
}

#[test]
fn the_app_pages_csp_loads_nothing_from_the_web() {
    let conf: Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
    let csp = conf["app"]["security"]["csp"].as_str().unwrap();
    // Every directive with all it allows. Scripts, workers and fonts fall back to `default-src`: Nexus's own files. Data
    // made in the page is only for images and sounds (studyAid's captures, canvas and recordings), and no source opens
    // the web.
    let allowed = [
        ("default-src", "'self'"),
        ("style-src", "'self' 'unsafe-inline'"),
        ("connect-src", "'self' ipc: http://ipc.localhost"),
        (
            "img-src",
            "'self' data: blob: studyaid-media: http://studyaid-media.localhost",
        ),
        (
            "media-src",
            "'self' data: blob: meeting-audio: http://meeting-audio.localhost studyaid-media: \
             http://studyaid-media.localhost",
        ),
        ("base-uri", "'self'"),
        // Every native form handles its submit in script; none posts anywhere.
        ("form-action", "'none'"),
    ];
    let directives: Vec<_> = csp
        .split(';')
        .filter_map(|d| d.trim().split_once(' '))
        .collect();
    assert_eq!(directives, allowed);
    assert_ne!(conf["app"]["withGlobalTauri"], true);
    assert!(
        conf["app"]["security"]
            .get("dangerousDisableAssetCspModification")
            .is_none()
    );
}
