//! Local rotating log file (RNF-11), behind the `log` facade everything already uses.
//! Code never logs payloads, notes, transcriptions or keys; `redact` is the guard for what slips into an error
//! message anyway (a server echoing a value, a token inside a URL).

use std::fmt::Arguments;
use std::ops::Range;
use std::sync::LazyLock;

use log::{LevelFilter, Record};
use regex::{Captures, Regex};
use tauri::Wry;
use tauri::plugin::TauriPlugin;
use tauri_plugin_log::fern::{Dispatch, FormatCallback, Output};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind, TimezoneStrategy};

use crate::log_table;

/// `nexus.log` in the app's log folder (`%LOCALAPPDATA%\com.wabstudio.nexus\logs`).
pub const FILE_NAME: &str = "nexus";
const MAX_FILE_BYTES: u128 = 1_000_000;
const KEEP_FILES: usize = 5;
/// Longer messages are cut: a long message is the likeliest to carry someone's text.
const MAX_MESSAGE_CHARS: usize = 300;

pub fn plugin() -> TauriPlugin<Wry> {
    tauri_plugin_log::Builder::new()
        .clear_targets()
        .target(
            Target::new(TargetKind::LogDir {
                file_name: Some(FILE_NAME.into()),
            })
            .format(line),
        )
        .target(Target::new(TargetKind::Stdout).format(line))
        // RF-67: Nexus's own lines also go to the log table, without the libraries' warnings.
        .target(
            Target::new(TargetKind::Dispatch(
                Dispatch::new().chain(Output::call(log_table::record)),
            ))
            .filter(|metadata| metadata.target().starts_with("nexus_lib")),
        )
        .max_file_size(MAX_FILE_BYTES)
        .rotation_strategy(RotationStrategy::KeepSome(KEEP_FILES))
        .timezone_strategy(TimezoneStrategy::UseLocal)
        // Libraries (HTTP, MCP) can log request bodies at debug: only their warnings get through.
        .level(LevelFilter::Warn)
        .level_for("nexus_lib", LevelFilter::Info)
        // RF-67: the UI's journey lines, which reach the table on their own (`log_table::record_ui`).
        .level_for(log_table::UI_TARGET, LevelFilter::Info)
        // Every target gets the message redacted; the file and the console add the time, level and module.
        .format(|out, message, _| out.finish(format_args!("{}", redact(&message.to_string()))))
        .build()
}

fn line(out: FormatCallback<'_>, message: &Arguments<'_>, record: &Record<'_>) {
    out.finish(format_args!(
        "{} {} {}: {}",
        TimezoneStrategy::UseLocal.get_now(),
        record.level(),
        record.target(),
        message
    ))
}

static RULES: LazyLock<[(Regex, &str); 7]> = LazyLock::new(|| {
    let rule = |pattern: &str, with| (Regex::new(pattern).expect("valid pattern"), with);
    [
        // A URL's query and a form's secret fields: OAuth codes, tokens, a Gmail search with addresses.
        rule(r#"\?[^\s)\]"']+"#, "?[query]"),
        rule(
            r"(?i)\b(code|token|access_token|refresh_token|key|secret|client_secret|password)=[^&\s]+",
            "${1}=[key]",
        ),
        // Keys and tokens: bearer headers, JWTs; any other long run of key characters is `KEY_RUN`.
        rule(r"(?i)bearer\s+\S+", "[key]"),
        rule(r"eyJ[\w-]+\.[\w-]+\.?[\w-]*", "[key]"),
        // Emails, also URL-encoded.
        rule(r"(?i)[\w.+-]+(@|%40)[\w-]+(\.[\w-]+)+", "[email]"),
        // Amounts with their currency, however short (`$500`, `89 USD`).
        rule(r"[$€£]\s?\d[\d.,]*", "[n]"),
        rule(r"(?i)\d[\d.,]*\s?(usd|cop|eur)\b", "[n]"),
    ]
});
static QUOTED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#""[^"]{16,}""#).unwrap());
/// Any long unbroken run of key characters: masked unless it is an id.
static KEY_RUN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[A-Za-z0-9+/_=-]{32,}").unwrap());
/// An id (a UUID) stays whole: the journey follows a meeting or a delivery by it (RF-67).
static UUID: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\b")
        .unwrap()
});
/// Amounts: 4 or more characters of digits and separators, from a digit to a digit (`41000`, `41.000`, `12,50`). An
/// HTTP status stays, also before a comma or a period (`status: 503,`); so do a duration (`1250 ms`), a version
/// (`v0.1.12`) and the digits inside an id (RF-67).
static NUMBERS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(\bv)?\d[\d.,]{2,}\d(\s?ms\b)?").unwrap());

/// Masks keys, emails and amounts, drops long quoted text (notes, transcriptions, JSON values) and cuts the message.
pub fn redact(message: &str) -> String {
    let mut text = QUOTED.replace_all(message, "\"[text]\"").into_owned();
    for (pattern, with) in RULES.iter() {
        text = pattern.replace_all(&text, *with).into_owned();
    }
    text = KEY_RUN
        .replace_all(&text, |found: &Captures| {
            let run = &found[0];
            if UUID
                .find(run)
                .is_some_and(|id| id.as_str().len() == run.len())
            {
                run.to_string()
            } else {
                "[key]".to_string()
            }
        })
        .into_owned();
    let ids: Vec<Range<usize>> = UUID.find_iter(&text).map(|id| id.range()).collect();
    text = NUMBERS
        .replace_all(&text, |found: &Captures| {
            let whole = found.get(0).map_or(0..0, |m| m.range());
            let in_id = ids
                .iter()
                .any(|id| id.start <= whole.start && whole.end <= id.end);
            if in_id || found.get(1).is_some() || found.get(2).is_some() {
                found[0].to_string()
            } else {
                "[n]".to_string()
            }
        })
        .into_owned();
    if text.chars().count() > MAX_MESSAGE_CHARS {
        text = text.chars().take(MAX_MESSAGE_CHARS).chain(['…']).collect();
    }
    text
}
