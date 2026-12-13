//! The PC itself (RF-71, RF-73): what the bar's Claude does on Windows only after the person's yes on a card.
//! Closing a window, locking, sleeping and typing into another app are its actions; opening things, media, the
//! clipboard and moving windows are tools Claude calls straight away (`adapters::mcp::pc`). Not an app: no view
//! and no switch in Settings › Apps.

pub mod connector;
pub mod names;

use serde_json::json;

use crate::core::module::{ActionSpec, ModuleSpec, ModuleView};

pub const ID: &str = "pc";
pub const CLOSE_WINDOW: &str = "close_window";
pub const LOCK: &str = "lock";
pub const SLEEP: &str = "sleep";
pub const TYPE_TEXT: &str = "type_text";

const RULES: &str = "The user's Windows PC. These actions need the user's yes, so they are cards: \
`close_window` («cierra Spotify», «close this window»: `window` is the app or title words, left out for the window \
that was in front before the bar opened); `lock` («bloquea el PC»); `sleep` («suspende el PC», «a dormir»); \
`type_text` («escribe en este chat que llego en 10 min», «responde que sí»): the exact text to type into the window \
that was in front, written as the user would send it, in the language of that conversation (read the screen with \
capture_screen when the reply depends on what is there). Minimizing, maximizing, restoring or moving a window, opening \
things, media and the clipboard are never cards: use the pc tools.";

pub fn spec() -> ModuleSpec {
    let none = json!({ "type": "object", "properties": {}, "additionalProperties": false });
    ModuleSpec {
        id: ID,
        actions: vec![
            ActionSpec {
                name: CLOSE_WINDOW,
                schema: json!({
                    "type": "object",
                    "description": "Close a window.",
                    "properties": {
                        "window": {
                            "type": "string", "maxLength": 200,
                            "description": "The app's name or words of the window's title; left out: the window in front before the bar opened."
                        }
                    },
                    "additionalProperties": false,
                }),
            },
            ActionSpec {
                name: LOCK,
                schema: none.clone(),
            },
            ActionSpec {
                name: SLEEP,
                schema: none,
            },
            ActionSpec {
                name: TYPE_TEXT,
                schema: json!({
                    "type": "object",
                    "description": "Type text into the window that was in front before the bar opened.",
                    "properties": {
                        "text": {
                            "type": "string", "minLength": 1, "maxLength": 4000,
                            "description": "Exactly what to type.",
                            "x-card": { "kind": "longText" }
                        }
                    },
                    "required": ["text"],
                    "additionalProperties": false,
                }),
            },
        ],
        rules: RULES.to_string(),
        view: ModuleView::None,
        enabled_by_default: true,
        check: None,
    }
}
