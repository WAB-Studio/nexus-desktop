//! Rust-side texts (tray, notifications): uses the same translation files as the UI.

use std::sync::RwLock;

use serde_json::Value;

use crate::core::settings::Language;

const ES: &str = include_str!(concat!(env!("OUT_DIR"), "/es.json"));
const EN: &str = include_str!(concat!(env!("OUT_DIR"), "/en.json"));

static LANGUAGE: RwLock<Language> = RwLock::new(Language::System);

/// The person's choice in Settings (RF-40).
pub fn set_language(language: Language) {
    *LANGUAGE.write().unwrap() = language;
}

/// `"es"` or `"en"`. System language: anything but Spanish is English.
pub fn language() -> &'static str {
    match *LANGUAGE.read().unwrap() {
        Language::Es => "es",
        Language::En => "en",
        Language::System if sys_locale::get_locale().is_some_and(|l| l.starts_with("es")) => "es",
        Language::System => "en",
    }
}

/// Dotted `key`, as in the UI: `app.quit`.
pub fn text(key: &str) -> String {
    text_in(language() == "es", key)
}

/// In a given language, for what follows another language than the person's (a meeting's note).
pub fn text_in(spanish: bool, key: &str) -> String {
    let all: Value =
        serde_json::from_str(if spanish { ES } else { EN }).expect("invalid translation file");
    all.pointer(&format!("/{}", key.replace('.', "/")))
        .and_then(Value::as_str)
        .unwrap_or(key)
        .to_string()
}
