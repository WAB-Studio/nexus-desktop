//! Rust-side texts (tray, notifications): uses the same translation files as the UI.

use std::sync::{LazyLock, RwLock};

use serde_json::Value;

use crate::core::settings::Language;

const ES: &str = include_str!(concat!(env!("OUT_DIR"), "/es.json"));
const EN: &str = include_str!(concat!(env!("OUT_DIR"), "/en.json"));

// Parsed once: notifications and the tray look texts up often (RNF-02).
static ES_TEXTS: LazyLock<Value> =
    LazyLock::new(|| serde_json::from_str(ES).expect("invalid translation file"));
static EN_TEXTS: LazyLock<Value> =
    LazyLock::new(|| serde_json::from_str(EN).expect("invalid translation file"));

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
    let all = if spanish { &ES_TEXTS } else { &EN_TEXTS };
    all.pointer(&format!("/{}", key.replace('.', "/")))
        .and_then(Value::as_str)
        .unwrap_or(key)
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::text_in;

    #[test]
    fn looks_up_both_languages_and_falls_back_to_the_key() {
        assert_eq!(text_in(true, "app.quit"), "Salir");
        assert_eq!(text_in(false, "app.quit"), "Quit");
        assert_eq!(text_in(true, "app.missing"), "app.missing");
        assert_eq!(text_in(false, "app.missing"), "app.missing");
    }
}
