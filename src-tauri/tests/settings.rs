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

#[test]
fn the_apps_order_is_saved_and_a_new_app_goes_last() {
    let dir = std::env::temp_dir().join(format!("nexus-order-{}", std::process::id()));
    let path = dir.join("settings.json");
    let mut registry = modules::registry(&dir);
    let ids = |registry: &nexus_lib::core::registry::ModuleRegistry| -> Vec<String> {
        registry.list().iter().map(|m| m.id.to_string()).collect()
    };
    let default = ids(&registry);
    assert!(default.len() >= 3);

    // An app turned off keeps its slot while the enabled ones move around it.
    registry.set_enabled(&default[1], false).unwrap();
    let mut enabled: Vec<String> = registry
        .list()
        .iter()
        .filter(|m| m.enabled)
        .map(|m| m.id.to_string())
        .collect();
    enabled.reverse();
    let order = registry.reorder_enabled(&enabled).unwrap();
    assert_eq!(order[1], default[1]);
    // Meetings and studyAid start off, so the first enabled slot is the one that takes the last enabled app.
    let first_on = default.iter().position(|id| enabled.contains(id)).unwrap();
    assert_eq!(order[first_on], enabled[0]);

    // Saved with an app that no longer exists, and without one that is new (here: the first default one).
    let mut saved: Vec<String> = vec!["gone".into()];
    saved.extend(order.iter().filter(|id| **id != default[0]).cloned());
    Settings {
        module_order: saved.clone(),
        ..Settings::default()
    }
    .save(&path)
    .unwrap();

    let mut next = modules::registry(&dir);
    Settings::load(&path)
        .expect("saved")
        .apply_modules(&mut next);
    let mut expected: Vec<String> = saved[1..].to_vec();
    expected.push(default[0].clone());
    assert_eq!(
        ids(&next),
        expected,
        "the unknown id is dropped and the new app goes last"
    );

    fs::remove_dir_all(dir).unwrap();
}
