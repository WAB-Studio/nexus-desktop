//! RNF-08: the embedded websites reach no Tauri command; studyAid's local page reaches only its voice (RF-35).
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
fn websites_get_no_ipc_and_studyaid_only_its_voice() {
    let all = capabilities();
    for capability in &all {
        let id = capability["identifier"].as_str().unwrap();
        // The websites are child webviews of the window `main`: a capability naming that window reaches them all.
        assert!(
            !labels(capability, "windows").contains(&"main"),
            "{id} grants the main window's websites"
        );
        let webs: Vec<_> = labels(capability, "webviews")
            .into_iter()
            .filter(|l| l.starts_with("web-"))
            .collect();
        let windows: Vec<_> = labels(capability, "windows")
            .into_iter()
            .filter(|l| l.starts_with("web-"))
            .collect();
        assert!(windows.is_empty(), "{id} names a website as a window");
        if id == "studyaid" {
            // Exact: no pattern reaches its tab `web-studyaid-tab` (RF-34).
            assert_eq!(webs, ["web-studyaid"]);
            assert_eq!(labels(capability, "windows"), Vec::<&str>::new());
            // Literal loopback only: a rebinding name (127.0.0.1.nip.io, localhost) doesn't match it.
            assert_eq!(
                capability["remote"]["urls"],
                serde_json::json!(["http://127.0.0.1:*/*"])
            );
            assert_eq!(
                labels(capability, "permissions"),
                [
                    "allow-studyaid-start-dictation",
                    "allow-studyaid-stop-dictation"
                ]
            );
        } else {
            assert!(webs.is_empty(), "{id} grants a website {webs:?}");
            assert!(
                capability.get("remote").is_none(),
                "{id} grants a remote origin"
            );
        }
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
    assert!(all.iter().any(|c| c["identifier"] == "studyaid"));
}

#[test]
fn the_app_pages_csp_loads_nothing_from_the_web() {
    let conf: Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
    let csp = conf["app"]["security"]["csp"].as_str().unwrap();
    assert!(csp.starts_with("default-src 'self';"), "{csp}");
    // script-src falls back to 'self'; no source opens a whole scheme or the web.
    let sources: Vec<&str> = csp.split([' ', ';']).collect();
    for unsafe_source in [
        "'unsafe-eval'",
        "script-src",
        "https:",
        "http:",
        "*",
        "data:",
        "blob:",
    ] {
        assert!(
            !sources.contains(&unsafe_source),
            "{unsafe_source} in {csp}"
        );
    }
    assert_ne!(conf["app"]["withGlobalTauri"], true);
    assert!(
        conf["app"]["security"]
            .get("dangerousDisableAssetCspModification")
            .is_none()
    );
}
