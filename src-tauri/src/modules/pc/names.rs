//! RF-71: which program or window the person means by a name, the same for Start-menu shortcuts and open windows.

use unicode_normalization::UnicodeNormalization;

/// Shortcuts that are no app to open.
const NOT_APPS: &[&str] = &[
    "uninstall",
    "desinstalar",
    "readme",
    "léeme",
    "help",
    "ayuda",
    "website",
];
/// A name shorter than this inside the one asked for is no match: "go" isn't "google chrome".
const MIN_INSIDE: usize = 4;

/// Lowercase letters and digits only, accents dropped: «Counter-Strike 2» is `counterstrike2`.
pub fn key(name: &str) -> String {
    name.nfd()
        .filter(char::is_ascii_alphanumeric)
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

/// The names `asked` means, each once and in order: those with the same name, else those whose name holds it (or
/// that it holds).
pub fn matching<'a>(asked: &str, names: impl IntoIterator<Item = &'a str>) -> Vec<&'a str> {
    let asked = key(asked);
    if asked.is_empty() {
        return Vec::new();
    }
    let names: Vec<(&str, String)> = names
        .into_iter()
        .map(|name| (name, key(name)))
        .filter(|(_, k)| !k.is_empty() && !NOT_APPS.iter().any(|w| k.contains(&key(w))))
        .collect();
    let exact: Vec<&(&str, String)> = names.iter().filter(|(_, k)| *k == asked).collect();
    let found: Vec<&(&str, String)> = if exact.is_empty() {
        names
            .iter()
            .filter(|(_, k)| {
                k.contains(&asked) || (k.len() >= MIN_INSIDE && asked.contains(k.as_str()))
            })
            .collect()
    } else {
        exact
    };
    let mut seen = Vec::new();
    let mut unique = Vec::new();
    for (name, k) in found {
        if !seen.contains(k) {
            seen.push(k.clone());
            unique.push(*name);
        }
    }
    unique
}
