//! RF-63: an app's website zoom moves in 10 % steps between 50 % and 200 %, and each app keeps its own.

use std::fs;

use nexus_lib::core::settings::Settings;
use nexus_lib::core::zoom::{clamp, follow};

#[test]
fn zoom_steps_by_ten_and_stays_in_range() {
    // WebView2's own steps (110 → 125, 80 → 75) become one 10 % step in their direction.
    assert_eq!(follow(100, 1.1), 110);
    assert_eq!(follow(110, 1.25), 120);
    assert_eq!(follow(80, 0.75), 70);
    // Ctrl 0, or a step onto 100 %.
    assert_eq!(follow(150, 1.0), 100);
    // Nexus's own change.
    assert_eq!(follow(130, 1.3), 130);
    // The ends hold.
    assert_eq!(follow(200, 2.5), 200);
    assert_eq!(follow(50, 0.33), 50);
    assert_eq!(clamp(125.0), 130);
    assert_eq!(clamp(10.0), 50);
    assert_eq!(clamp(500.0), 200);
}

#[test]
fn each_app_keeps_its_zoom_across_a_restart() {
    let dir = std::env::temp_dir().join(format!("nexus-zoom-{}", std::process::id()));
    let path = dir.join("settings.json");
    let mut settings = Settings::default();
    settings.set_web_zoom("studyaid", 125);
    settings.set_web_zoom("homefund", 90);
    settings.save(&path).unwrap();

    let loaded = Settings::load(&path).expect("saved");
    assert_eq!(loaded.zoom_of("studyaid"), 130);
    assert_eq!(loaded.zoom_of("homefund"), 90);
    assert_eq!(loaded.zoom_of("nodex"), 100, "an app never zoomed");

    let mut reset = loaded;
    reset.set_web_zoom("studyaid", 100);
    assert!(
        !reset.web_zoom.contains_key("studyaid"),
        "100 % is not kept"
    );

    fs::remove_dir_all(dir).unwrap();
}
