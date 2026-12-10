//! WordBook (RF-25, RF-26): a word looked up in the bar, or selected in any app with its sentence, is saved through
//! WordBook's MCP `save_word`; questions read it with `search_words` and `get_word`. The action's schema mirrors
//! `save_word`'s input in `WAB-Studio/shelf` (`apps/wordbook/lib/mcp/tools.ts`).

pub mod lookup;
pub mod shortcut;

use serde_json::json;

use crate::adapters::mcp::McpTools;
use crate::core::module::{ActionSpec, ModuleSpec, ModuleView};

pub const ID: &str = "wordbook";

/// Dictionary form, translations, definition and real sentences only, seeded from WordBook's MCP instructions.
pub const DEFAULT_RULES: &str = include_str!("../../../../rules/wordbook/rules.md");

pub const TOOLS: McpTools = McpTools {
    actions: &[("save", "save_word")],
    queries: &["search_words", "get_word"],
};

/// `rules`: the person's copy of `DEFAULT_RULES`.
pub fn spec(rules: String) -> ModuleSpec {
    ModuleSpec {
        id: ID,
        actions: vec![ActionSpec {
            name: "save",
            schema: save_schema(),
        }],
        rules,
        view: ModuleView::Web {
            url: "https://wordbookapp.vercel.app",
        },
        enabled_by_default: true,
        check: None,
    }
}

fn save_schema() -> serde_json::Value {
    let text = |max: u32, description: &str| json!({ "type": "string", "minLength": 1, "maxLength": max, "description": description });
    let mut word = text(
        100,
        "The English word or expression in its dictionary form (run, not ran; give up), up to 5 words.",
    );
    word["pattern"] = json!("^\\S+(\\s+\\S+){0,4}$");
    let mut sentence = text(
        500,
        "The English sentence where the person read the word, exactly as read, 2 to 60 words. Never invented.",
    );
    sentence["pattern"] = json!("^\\S+(\\s+\\S+){1,59}$");
    // RF-26: the core drops a sentence that isn't in the phrase (`core::quoted`).
    sentence["x-quoted"] = json!(true);
    json!({
        "type": "object",
        "properties": {
            "word": word,
            "translations": {
                "type": "array",
                "items": text(120, "A Spanish translation."),
                "minItems": 1,
                "maxItems": 10,
                "description": "Its Spanish translations, the main one first."
            },
            "definition": text(500, "Its definition in one or two sentences."),
            "sentence": sentence,
            "sentenceTranslation": text(500, "The Spanish translation of that sentence; required with a sentence."),
        },
        "required": ["word", "translations"],
        // WordBook records a sentence only together with its translation.
        "dependentRequired": {
            "sentence": ["sentenceTranslation"],
            "sentenceTranslation": ["sentence"]
        },
        "additionalProperties": false
    })
}
