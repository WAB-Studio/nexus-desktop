//! Rust-side texts (tray, notifications): uses the same translation files as the UI.

use serde_json::Value;

const ES: &str = include_str!(concat!(env!("OUT_DIR"), "/es.json"));
const EN: &str = include_str!(concat!(env!("OUT_DIR"), "/en.json"));

/// Dotted `key`, as in the UI: `app.quit`. System language; anything but Spanish is English.
pub fn text(key: &str) -> String {
    let spanish = sys_locale::get_locale().is_some_and(|l| l.starts_with("es"));
    text_in(spanish, key)
}

/// In a given language, for what follows another language than the system's (a meeting's note).
pub fn text_in(spanish: bool, key: &str) -> String {
    let all: Value =
        serde_json::from_str(if spanish { ES } else { EN }).expect("invalid translation file");
    all.pointer(&format!("/{}", key.replace('.', "/")))
        .and_then(Value::as_str)
        .unwrap_or(key)
        .to_string()
}
