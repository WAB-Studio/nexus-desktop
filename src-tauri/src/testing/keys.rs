//! The test MCP's `press` and `hotkey` in `uiautomation`'s key syntax. Only letters, digits and `_` go inside its
//! braces, so nothing else can be injected; a single character is typed as literal text.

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

fn failed(e: impl std::fmt::Display) -> PortError {
    PortError::Failed(e.to_string())
}
