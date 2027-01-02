//! RNF-14: an update from the tray installs with no installer window, one the person waits for shows its progress, and
//! Nexus reopens by itself.

use nexus_lib::updater::installer_args;

const CONFIG: &str = include_str!("../../tauri.conf.json");
const HOOKS: &str = include_str!("../../installer/migration.nsh");

#[test]
fn updates_install_per_user_and_show_the_installer_only_to_who_waits_for_it() {
    let config: serde_json::Value = serde_json::from_str(CONFIG).unwrap();
    assert_eq!(
        config["plugins"]["updater"]["windows"]["installMode"], "passive",
        "a quiet install shows nothing while Nexus is closed"
    );
    assert!(installer_args(false).contains(&"/S"));
    assert!(!installer_args(true).contains(&"/S"));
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
