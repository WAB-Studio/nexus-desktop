//! RNF-14: an update installs with no installer window and Nexus reopens by itself.

const CONFIG: &str = include_str!("../../tauri.conf.json");
const HOOKS: &str = include_str!("../../installer/migration.nsh");

#[test]
fn updates_install_quietly_per_user_with_no_installer_ui() {
    let config: serde_json::Value = serde_json::from_str(CONFIG).unwrap();
    assert_eq!(
        config["plugins"]["updater"]["windows"]["installMode"], "quiet",
        "a passive install shows NSIS's progress window"
    );
    // Silent NSIS can't show the UAC prompt: a per-machine install would fail.
    assert_eq!(
        config["bundle"]["windows"]["nsis"]["installMode"],
        "currentUser"
    );
    assert!(
        !HOOKS.contains("MessageBox") || HOOKS.contains("IfSilent"),
        "a hook dialog would show during a quiet update"
    );
}
