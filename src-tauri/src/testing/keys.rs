//! The test MCP's `press` and `hotkey` in `uiautomation`'s key syntax. Only letters, digits and `_` go inside its
//! braces, so nothing else can be injected; a single character is typed as literal text, like `type`'s.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use super::tools::blocking;
use crate::adapters::windows::desktop;
use crate::ports::PortError;

pub enum Keys {
    /// One character, typed as is.
    Text(String),
    /// A named key in braces, like `{ENTER}`.
    Named(String),
}

/// Any single character, or a key name (`enter`, `esc`, `page_up`, `arrowdown`…).
pub fn key(key: &str) -> Result<Keys, PortError> {
    let mut chars = key.chars();
    if let (Some(c), None) = (chars.next(), chars.next()) {
        return Ok(Keys::Text(c.to_string()));
    }
    Ok(Keys::Named(format!("{{{}}}", name(key)?)))
}

/// `ctrl+shift+k` → `{CTRL}{SHIFT}(K)`; a named last key stays in braces (`alt+space` → `{ALT}{SPACE}`).
pub fn hotkey(keys: &str) -> Result<String, PortError> {
    let parts: Vec<&str> = keys.split('+').map(str::trim).collect();
    let (key, modifiers) = parts.split_last().ok_or_else(|| failed("no keys"))?;
    let mut expression = String::new();
    for modifier in modifiers {
        expression += &format!("{{{}}}", name(modifier)?);
    }
    let key = name(key)?;
    expression += &if key.len() == 1 {
        format!("({key})")
    } else {
        format!("{{{key}}}")
    };
    Ok(expression)
}

/// Upper case, with the browser's names (`ArrowDown`, `Escape`) taken too.
fn name(key: &str) -> Result<String, PortError> {
    if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err(failed(format!("not a key: {key:?}")));
    }
    let key = key.to_ascii_uppercase();
    match key.strip_prefix("ARROW") {
        Some(arrow) if !arrow.is_empty() => Ok(arrow.to_string()),
        _ => Ok(key),
    }
}

/// Types `text` only while a Nexus window is in front and the call is still waited on: the typing thread can't be
/// killed, so when the call's time runs out (the future is dropped) it stops at the next character instead of
/// typing on into whatever window comes to the front.
pub(super) async fn type_in_nexus(text: String) -> Result<(), PortError> {
    struct StopOnDrop(Arc<AtomicBool>);
    impl Drop for StopOnDrop {
        fn drop(&mut self) {
            self.0.store(true, Ordering::Relaxed);
        }
    }
    let stop = StopOnDrop(Arc::default());
    let stopped = stop.0.clone();
    let nexus = std::process::id();
    let result = blocking(move || {
        desktop::type_text(&text, || {
            !stopped.load(Ordering::Relaxed) && desktop::foreground_process() == nexus
        })
    })
    .await;
    drop(stop);
    result
}

fn failed(e: impl std::fmt::Display) -> PortError {
    PortError::Failed(e.to_string())
}
