//! Nodex (RF-16, RF-17, RF-18, RF-19, RF-41): new notes, the journal, edits and secrets go to Nodex's MCP write
//! tools; questions are answered by Claude with its read-only tools. Each action's schema mirrors its tool's input in
//! `WAB-Studio/shelf` (`apps/nodex/lib/mcp/tools.ts`), so the validated payload is the tool's arguments.

mod connector;
pub mod privacy;

use serde_json::json;

use crate::adapters::mcp::McpTools;
use crate::core::command::Command;
use crate::core::module::{ActionSpec, ModuleSpec, ModuleView};
use crate::core::registry::CommandError;

pub use connector::NodexConnector;

pub const ID: &str = "nodex";

/// `save_secret`'s value: masked on the card, sent only to Nodex, never kept by Nexus (RNF-09).
pub const SECRET_FIELD: &str = "value";

/// RNF-09: added to the phrase by the card's "Save as a secret", after Nodex's check refused it in a note.
pub const AS_SECRET: &str = "(It holds a password, a PIN or a key: save it with Nodex's save_secret beside a \
                             fitting note, never in a note's text, a title or the journal.)";

/// What may and may not be written to Nodex, seeded from Nodex's own MCP instructions.
pub const DEFAULT_RULES: &str = include_str!("../../../../rules/nodex/rules.md");

pub const TOOLS: McpTools = McpTools {
    actions: &[
        ("note", "write_note"),
        ("journal", "append_diary"),
        ("edit", "edit_note"),
        ("save_secret", "save_secret"),
    ],
    // `read_secret` is read-only too, but every read mails the person: the bar never calls it.
    queries: &["read_index", "search_notes", "read_note", "list_backlinks"],
};

/// `rules`: the person's copy of `DEFAULT_RULES`.
pub fn spec(rules: String) -> ModuleSpec {
    ModuleSpec {
        id: ID,
        actions: actions(),
        rules,
        view: ModuleView::Web {
            url: "https://nodexshelf.vercel.app",
        },
        enabled_by_default: true,
        check: Some(check),
    }
}

/// RNF-09: a secret, a card or an account number never goes into a note's text or the journal; it goes to
/// `save_secret`, whose value Nodex keeps encrypted. The detail names the field, the line and the kind, never the value.
fn check(command: &Command) -> Result<(), CommandError> {
    let Some(fields) = command.payload.as_object() else {
        return Ok(());
    };
    for (field, value) in fields {
        if command.action == "save_secret" && field == SECRET_FIELD {
            continue;
        }
        if let Some(hit) = value.as_str().and_then(privacy::find_secret) {
            return Err(CommandError::Refused {
                code: "nodex.errors.secret",
                detail: format!("{field}: line {}: {:?}", hit.line, hit.kind),
            });
        }
    }
    Ok(())
}

fn actions() -> Vec<ActionSpec> {
    vec![
        // RF-16: `write_note` without `baseVersion` only creates.
        ActionSpec {
            name: "note",
            schema: json!({
                "type": "object",
                "properties": {
                    "title": { "type": "string", "minLength": 1, "description": "Title of the new note." },
                    "folder": {
                        "type": "string",
                        "description": "Always read the folders with read_index first. The existing folder that fits best, as listed there (up to three names joined by '/'); a new folder only when none fits; empty (the root) only for a note that fits no folder at all.",
                        "x-card": { "kind": "folders", "tool": "read_index" }
                    },
                    "body": {
                        "type": "string",
                        "description": "Full Markdown text, not starting with the title.",
                        "x-card": { "kind": "longText" }
                    }
                },
                "required": ["title", "folder", "body"],
                "additionalProperties": false
            }),
        },
        // RF-17: Nodex picks today's journal note (Bogotá) and adds the time.
        ActionSpec {
            name: "journal",
            schema: json!({
                "type": "object",
                "properties": {
                    "text": {
                        "type": "string",
                        "pattern": "^[^\\r\\n]+$",
                        "description": "One line for today's journal, without line breaks."
                    }
                },
                "required": ["text"],
                "additionalProperties": false
            }),
        },
        // RF-18: adding is replacing a passage with itself plus the new text.
        ActionSpec {
            name: "edit",
            schema: json!({
                "type": "object",
                "properties": {
                    "note": { "type": "string", "minLength": 1, "description": "Title or id of the note." },
                    "passage": {
                        "type": "string",
                        "minLength": 1,
                        "description": "Exact passage that changes; it must appear once in the note.",
                        "x-card": { "kind": "longText" }
                    },
                    "replacement": {
                        "type": "string",
                        "description": "Text that replaces it; empty deletes it.",
                        "x-card": { "kind": "longText" }
                    }
                },
                "required": ["note", "passage", "replacement"],
                "additionalProperties": false
            }),
        },
        // RC-40 in shelf: the value goes in encrypted beside a note; the connector creates the note first when it
        // doesn't exist. The label lives in the clear, so Nodex refuses one that looks like a secret.
        ActionSpec {
            name: "save_secret",
            schema: json!({
                "type": "object",
                "properties": {
                    SECRET_FIELD: {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 2000,
                        "description": "The password, PIN or key exactly as given. Only here: never in a note's text or the journal.",
                        "x-card": { "kind": "secret" }
                    },
                    "label": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 80,
                        "pattern": "^[^\\r\\n]+$",
                        "description": "What the value opens, in a few words («Contraseña», «PIN del portátil»); never the value itself."
                    },
                    "note": {
                        "type": "string",
                        "minLength": 1,
                        "description": "Title of the note it is kept beside: an existing note found with search_notes, or a sensible new title («Wifi»)."
                    },
                    "folder": {
                        "type": "string",
                        "description": "Only when the note doesn't exist yet: the folder of the new note, as for a new note.",
                        "x-card": { "kind": "folders", "tool": "read_index" }
                    }
                },
                "required": [SECRET_FIELD, "label", "note"],
                "additionalProperties": false
            }),
        },
    ]
}
