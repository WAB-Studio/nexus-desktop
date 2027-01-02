//! studyAid's agents in a test run (RNF-07): each task gets the answer `studyaid.json` has for its agent, never Claude's.
//! They fit the server's fixtures: a turn, a submission and its close, a course proposed with its logo, a manual written
//! and an exercise generated go through all the server does with them.

use std::sync::LazyLock;
use std::time::Duration;

use reqwest::Client;
use serde_json::{Value, json};
use tokio::sync::mpsc::UnboundedSender;
use tokio::sync::watch;
use tokio::time::sleep;
use uuid::Uuid;

use crate::adapters::claude::runner::{Callback, Said, result, stopped};

/// By `<agent> <task>`, or by its agent. `calls`: the server's tools it calls first.
static ANSWERS: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("studyaid.json")).expect("invalid testing/studyaid.json")
});

/// studyAid's `TASK_HEADER`.
const TASK_HEADER: &str = "x-studyaid-task";
/// A message with this in it is answered after `SLOW`: time to see what shows meanwhile, or to stop it.
const SLOW_MARK: &str = "[slow]";
const SLOW: Duration = Duration::from_secs(30);
/// Between steps and pieces, so the view shows them one after another.
const GAP: Duration = Duration::from_millis(150);

/// How the student's Claude is in the scenario.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum FakeClaude {
    Answers,
    /// It also does what the server has to do with nobody asking, which the others leave waiting.
    AlsoUnasked,
    /// The plan reached its limit, for two minutes: the server leaves its pending work until then.
    Limited,
    SignedOut,
    Offline,
}

/// As `Runner::run`.
pub async fn run(
    claude: FakeClaude,
    task: &Value,
    back: Callback<'_>,
    stop: &mut watch::Receiver<bool>,
    said: &UnboundedSender<Said>,
) -> Value {
    let started = chrono::Utc::now();
    let session = &task["session"];
    let session = match (session["kind"].as_str(), session["fork"].as_bool()) {
        (Some("resume"), Some(false)) => session["id"].as_str().map(Into::into),
        (Some("new" | "resume"), _) => Some(Uuid::new_v4().to_string()),
        _ => None,
    };
    let failed = |code: &str| json!({ "kind": "failed", "code": code, "message": "A test run." });
    let outcome = async {
        match claude {
            FakeClaude::Answers | FakeClaude::AlsoUnasked => answer(task, back, said)
                .await
                .unwrap_or_else(|| failed("sdk_error")),
            FakeClaude::Limited => {
                let resets = chrono::Utc::now() + chrono::Duration::minutes(2);
                let text = "You've hit your limit (a test run)";
                json!({ "kind": "usage_limit", "whole": true, "resetsAt": resets.to_rfc3339_opts(chrono::SecondsFormat::Millis, true), "text": text })
            }
            FakeClaude::SignedOut => failed("not_logged_in"),
            FakeClaude::Offline => failed("network"),
        }
    };
    let outcome = tokio::select! {
        biased;
        () = stopped(stop) => json!({ "kind": "stopped" }),
        outcome = outcome => outcome,
    };
    result(started, session, outcome)
}

/// `None`: nothing is written for this agent.
async fn answer(task: &Value, back: Callback<'_>, said: &UnboundedSender<Said>) -> Option<Value> {
    let agent = task["agent"].as_str()?;
    let named = format!("{agent} {}", task["task"].as_str().unwrap_or_default());
    let mut answer = ANSWERS.get(&named).or_else(|| ANSWERS.get(agent))?.clone();
    let message = task["message"]["text"].as_str().unwrap_or_default();
    if agent == "manual" {
        write_asked(&mut answer["output"], message);
    }
    let mut step = 0;
    let mut now = |tool: Value| {
        step += 1;
        let _ = said.send(("activity".into(), json!({ "step": step, "tool": tool })));
    };
    now(Value::Null);
    sleep(if message.contains(SLOW_MARK) {
        SLOW
    } else {
        GAP
    })
    .await;
    for call in answer["calls"].as_array().into_iter().flatten() {
        now(call["tool"].clone());
        use_tool(task, back, call).await;
        sleep(GAP).await;
    }
    if task["show"] == "text" {
        let blocks = answer["blocks"].as_array().into_iter().flatten();
        for piece in blocks
            .filter_map(Value::as_str)
            .flat_map(|block| block.split_inclusive(' '))
        {
            let _ = said.send(("delta".into(), json!({ "text": piece })));
            sleep(GAP / 3).await;
        }
    }
    let mut outcome =
        json!({ "kind": "done", "blocks": answer.get("blocks").unwrap_or(&json!([])) });
    for given in ["output", "logos"] {
        if let Some(value) = answer.get(given) {
            outcome[given] = value.clone();
        }
    }
    Some(outcome)
}

/// The section `studyaid.json` has, once for each topic its message asks for: the server takes only those.
fn write_asked(output: &mut Value, message: &str) {
    let asked = message.rsplit("<task>").next().unwrap_or_default();
    let section = output["sections"][0].clone();
    let sections = asked.split('`').skip(1).step_by(2).map(|topic| {
        let mut section = section.clone();
        section["topic"] = topic.into();
        section
    });
    output["sections"] = sections.collect();
}

/// The server's MCP answers each request by itself: no session to open. What it refuses is in the run's log.
async fn use_tool(task: &Value, back: Callback<'_>, call: &Value) {
    let params = json!({ "name": call["tool"], "arguments": call["input"] });
    let sent = Client::new()
        .post(format!("{}/mcp", back.base))
        .bearer_auth(back.key)
        .header(TASK_HEADER, task["id"].as_str().unwrap_or_default())
        .header("accept", "application/json, text/event-stream")
        .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": params }))
        .send()
        .await;
    let answer = match sent {
        Ok(answer) => answer.text().await.unwrap_or_default(),
        Err(e) => e.without_url().to_string(),
    };
    if !answer.contains("\"result\"") || answer.contains("\"isError\":true") {
        log::warn!(
            "test run: studyAid refused the tool {}: {answer}",
            call["tool"]
        );
    }
}
