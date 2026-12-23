//! What the test MCP offers, with its schemas (`SPEC.md`, Test plan).

use std::time::Duration;

use rmcp::model::Tool;
use serde_json::{Map, Value, json};

/// The longest a `wait_…` waits, inside a call's limit.
pub const MAX_WAIT: Duration = Duration::from_secs(15);
/// The properties a call may leave out.
const OPTIONAL: [&str; 3] = ["window", "view", "unsure"];

pub fn tools() -> Vec<Tool> {
    let window = json!({ "type": "string", "enum": ["main", "bar", "meeting-prompt"], "description": "Nexus window; the one in front if left out" });
    let text = |description: &str| json!({ "type": "string", "description": description });
    let element = json!({ "type": "integer", "minimum": 0, "description": "The [ref] of an element of the last ui_tree" });
    let fraction = json!({ "type": "number", "minimum": 0, "maximum": 1 });
    let place = json!({ "type": "object", "properties": { "x": fraction, "y": fraction }, "required": ["x", "y"], "description": "From 0, its left or top, to 1" });
    let wait = json!({ "type": "integer", "minimum": 0, "maximum": MAX_WAIT.as_millis() as u64 });
    let tool = |name: &'static str, description: &'static str, properties: Value| {
        let required: Vec<&String> = properties
            .as_object()
            .unwrap()
            .keys()
            .filter(|k| !OPTIONAL.contains(&k.as_str()))
            .collect();
        let schema = json!({ "type": "object", "properties": properties, "required": required });
        Tool::new(
            name,
            description,
            serde_json::from_value::<Map<String, Value>>(schema).unwrap(),
        )
    };
    vec![
        tool(
            "screenshot",
            "PNG of a Nexus window",
            json!({ "window": window }),
        ),
        tool(
            "ui_tree",
            "UI Automation tree of the visible Nexus windows (or one): role, name, automation id, rectangle, focus. Each line starts with the [ref] that `click` takes",
            json!({ "window": window }),
        ),
        tool(
            "click",
            "Clicks the center of an element from the last ui_tree",
            json!({ "ref": element }),
        ),
        tool(
            "click_at",
            "Clicks a point inside an element, for what the tree has no element of: a drawing, a diagram",
            json!({ "ref": element, "x": fraction, "y": fraction }),
        ),
        tool(
            "drag",
            "Presses the mouse at a point of an element, moves it to another one and lets go: a stroke in the drawing, a pane's edge, a floating card inside the window's own element",
            json!({ "ref": element, "from": place, "to": place }),
        ),
        tool(
            "scroll",
            "Turns the mouse's wheel over the center of an element; call ui_tree again to see what came",
            json!({ "ref": element, "pages": { "type": "number", "minimum": -20, "maximum": 20, "description": "How many times the element's height; negative goes up" } }),
        ),
        tool(
            "type",
            "Types literal text into the Nexus window in front",
            json!({ "text": text("Text to type") }),
        ),
        tool(
            "press",
            "Presses one key in the Nexus window in front",
            json!({ "key": text("Any single character, or a name: enter, esc, tab, space, up, down, left, right, backspace, delete, home, end, pageup, pagedown, f1…f12") }),
        ),
        tool(
            "hotkey",
            "Presses a key combination in the Nexus window in front, or one of Nexus's global shortcuts anywhere",
            json!({ "keys": text("Like ctrl+shift+k or alt+space") }),
        ),
        tool(
            "read_state",
            "The bar (closed, idle, thinking, card with its action and fields, answer, choices, error with its code), background sync jobs, history, modules, notifications, meetings, the server each module points to, what the fakes received, and studyAid's link, its flows that run and the files its server does not have",
            json!({}),
        ),
        tool(
            "wait_bar",
            "Waits until the bar isn't thinking (at most timeout_ms, up to 15000) and returns what it shows, as read_state's bar",
            json!({ "timeout_ms": wait }),
        ),
        tool(
            "wait_studyaid",
            "Waits until nothing the student asked studyAid for is running and their files are sent (at most timeout_ms, up to 15000) and returns read_state's studyaid",
            json!({ "timeout_ms": wait }),
        ),
        tool(
            "studyaid_say",
            "What studyAid hears from now on when it records or dictates, as if the student said it; the microphone only gives tones",
            json!({ "text": text("What is said"), "unsure": { "type": "array", "items": { "type": "string" }, "description": "The words of it Whisper is not sure of" } }),
        ),
        tool(
            "open_main_window",
            "Opens the main window or brings it to the front, on a view if given",
            json!({ "view": text("Optional: settings, inbox, history, sync, a module's id (homefund, nodex, meetings…), or a place inside studyAid, as studyaid/roadmap, studyaid/review, studyaid/settings or studyaid/exercises/<id>") }),
        ),
        tool("read_logs", "Last lines of Nexus's log file", json!({})),
        tool(
            "set_scenario",
            "Puts the fakes, Claude and the meetings in a state. studyaid_work lets studyAid's pending work run; claude_usage_limit is only for studyAid's agents",
            json!({ "name": { "type": "string", "enum": ["fake", "inbox_3", "homefund_down", "offline", "no_claude_session", "two_meetings", "drive_down", "studyaid_down", "studyaid_outdated", "studyaid_not_invited", "studyaid_work", "claude_usage_limit"] } }),
        ),
        tool(
            "real_meters",
            "Meetings' meters before recording hear this PC's real microphone and audio (on) or the fake tones (off, the default). Recordings always hear the fake tones; the meters only measure, nothing is kept or sent. Reopen the Meetings view or change a source to apply",
            json!({ "on": { "type": "boolean" } }),
        ),
        tool(
            "meeting_live_line",
            "Adds a finished line to a recording's live transcript, as if Deepgram heard it; a line of the others' that asks me something gets the fake copilot's answer (with [skip] in it, the fake says it asks nothing)",
            json!({ "meeting": { "type": "integer", "minimum": 0, "description": "The recording's place in start order, 0 the first" }, "speaker": { "type": "string", "enum": ["others", "me"] }, "text": text("What was said") }),
        ),
        tool(
            "nodex_note",
            "As the person on Nodex's website: moves a note the fake Nodex wrote in this run (its id or title) to the trash, restores it, or deletes it for good. Answers its id",
            json!({ "note": text("The note's id or title"), "state": { "type": "string", "enum": ["trashed", "restored", "deleted"] } }),
        ),
        tool("app_version", "The version of Nexus running", json!({})),
        tool(
            "install_update",
            "Checks for a newer signed version now; if there is one it downloads, installs and restarts Nexus (the test MCP comes back on with the same key and scenario, on the address in test-mcp-address.txt if the port changed). Returns what it found",
            json!({}),
        ),
        tool(
            "reset",
            "Clears what the fakes received and the history saved in this test run; back to the fake scenario",
            json!({}),
        ),
    ]
}
