//! RF-40: what is changed in Settings is saved and applied on the next start.

use std::fs;

use nexus_lib::core::settings::{Language, Settings};
use nexus_lib::modules;

#[test]
fn settings_saved_are_applied_on_the_next_start() {
    let dir = std::env::temp_dir().join(format!("nexus-settings-{}", std::process::id()));
    let path = dir.join("settings.json");
    assert_eq!(Settings::load(&path), None, "no file: the first start");

    let mut changed = Settings {
        shortcut: Some("Ctrl+Shift+K".into()),
        language: Language::Es,
        accent: Some("#ff8800".into()),
        claude_model: Some("claude-sonnet-5-5".into()),
        ..Settings::default()
    };
    changed.modules.insert("meetings".into(), true);
    changed.modules.insert("nodex".into(), false);
    changed.save(&path).unwrap();

    // Next start: a fresh registry, every module at its default, then the saved settings.
    let loaded = Settings::load(&path).expect("saved");
    assert_eq!(loaded, changed);
    let mut registry = modules::registry(&dir);
    loaded.apply_modules(&mut registry);
    let enabled: Vec<_> = registry.enabled().iter().map(|m| m.id).collect();
    // The two switched modules follow the file; the others keep their defaults.
    assert!(enabled.contains(&"meetings") && !enabled.contains(&"nodex"));

    fs::remove_dir_all(dir).unwrap();
}
