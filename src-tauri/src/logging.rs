//! Local rotating log file (RNF-11), behind the `log` facade everything already uses.
//! Code never logs payloads, notes, transcriptions or keys; `redact` is the guard for what slips into an error
//! message anyway (a server echoing a value, a token inside a URL).

use std::sync::LazyLock;

use log::LevelFilter;
use regex::Regex;
use tauri::Wry;
use tauri::plugin::TauriPlugin;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind, TimezoneStrategy};

/// `nexus.log` in the app's log folder (`%LOCALAPPDATA%\com.wabstudio.nexus\logs`).
pub const FILE_NAME: &str = "nexus";
const MAX_FILE_BYTES: u128 = 1_000_000;
const KEEP_FILES: usize = 5;
/// Longer messages are cut: a long message is the likeliest to carry someone's text.
const MAX_MESSAGE_CHARS: usize = 300;

pub fn plugin() -> TauriPlugin<Wry> {
    tauri_plugin_log::Builder::new()
        .clear_targets()
        .target(Target::new(TargetKind::LogDir {
            file_name: Some(FILE_NAME.into()),
        }))
        .target(Target::new(TargetKind::Stdout))
        .max_file_size(MAX_FILE_BYTES)
        .rotation_strategy(RotationStrategy::KeepSome(KEEP_FILES))
        .timezone_strategy(TimezoneStrategy::UseLocal)
        // Libraries (HTTP, MCP) can log request bodies at debug: only their warnings get through.
        .level(LevelFilter::Warn)
        .level_for("nexus_lib", LevelFilter::Info)
        .format(|out, message, record| {
            out.finish(format_args!(
                "{} {} {}: {}",
                TimezoneStrategy::UseLocal.get_now(),
                record.level(),
                record.target(),
                redact(&message.to_string())
            ))
        })
        .build()
}

static RULES: LazyLock<[(Regex, &str); 4]> = LazyLock::new(|| {
    let rule = |pattern: &str, with| (Regex::new(pattern).expect("valid pattern"), with);
    [
        // Keys and tokens: bearer headers, JWTs, any long unbroken run of key characters.
        rule(r"(?i)bearer\s+\S+", "[key]"),
        rule(r"eyJ[\w-]+\.[\w-]+\.?[\w-]*", "[key]"),
        rule(r"[A-Za-z0-9+/_=-]{32,}", "[key]"),
        // Amounts: 4 or more characters of digits and separators, from a digit to a digit (`41000`, `41.000`,
        // `12,50`). An HTTP status stays, also before a comma or a period (`status: 503,`).
        rule(r"\d[\d.,]{2,}\d", "[n]"),
    ]
});
static QUOTED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#""[^"]{16,}""#).unwrap());

/// Masks keys and amounts, drops long quoted text (notes, transcriptions, JSON values) and cuts the message.
pub fn redact(message: &str) -> String {
    let mut text = QUOTED.replace_all(message, "\"[text]\"").into_owned();
    for (pattern, with) in RULES.iter() {
        text = pattern.replace_all(&text, *with).into_owned();
    }
    if text.chars().count() > MAX_MESSAGE_CHARS {
        text = text.chars().take(MAX_MESSAGE_CHARS).chain(['…']).collect();
    }
    text
}
