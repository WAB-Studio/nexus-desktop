//! Textos del lado Rust (bandeja, avisos): usa los mismos archivos de traducción que la interfaz.

use serde_json::Value;

const ES: &str = include_str!(concat!(env!("OUT_DIR"), "/es.json"));
const EN: &str = include_str!(concat!(env!("OUT_DIR"), "/en.json"));

/// `key` con puntos, como en la interfaz: `app.quit`. Idioma del sistema; si no es español, inglés.
pub fn text(key: &str) -> String {
    let spanish = sys_locale::get_locale().is_some_and(|l| l.starts_with("es"));
    let all: Value = serde_json::from_str(if spanish { ES } else { EN })
        .expect("archivo de traducción inválido");
    all.pointer(&format!("/{}", key.replace('.', "/")))
        .and_then(Value::as_str)
        .unwrap_or(key)
        .to_string()
}
