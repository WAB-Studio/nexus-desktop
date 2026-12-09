//! JSON lines with the sidecar: one `Request` per stdin line, one `Response` per stdout line.
//! Mirrors `sidecar/claude/src/protocol.ts`.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::core::command::{Command, Draft, Labels};
use crate::core::module::ModuleSpec;
use crate::ports::{Interpretation, PortError};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Request<'a> {
    pub id: u64,
    pub text: &'a str,
    pub model: &'a str,
    pub modules: Vec<Module<'a>>,
    pub current: Option<&'a Draft>,
    pub mcp_servers: &'a [McpServer],
}

#[derive(Serialize)]
pub struct Module<'a> {
    id: &'a str,
    rules: &'a str,
    actions: Vec<Action<'a>>,
}

#[derive(Serialize)]
struct Action<'a> {
    name: &'a str,
    schema: &'a Value,
}

impl<'a> From<&'a ModuleSpec> for Module<'a> {
    fn from(spec: &'a ModuleSpec) -> Self {
        Self {
            id: spec.id,
            rules: &spec.rules,
            actions: spec
                .actions
                .iter()
                .map(|a| Action {
                    name: a.name,
                    schema: &a.schema,
                })
                .collect(),
        }
    }
}

/// An app's MCP server that Claude may read from to answer questions (RF-05). Only the tools in
/// `read_tools` can be called; the sidecar denies the rest.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServer {
    pub name: String,
    pub url: String,
    pub token: String,
    pub read_tools: Vec<String>,
}

#[derive(Deserialize)]
pub struct Response {
    pub id: u64,
    #[serde(flatten)]
    pub outcome: Outcome,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Outcome {
    Reply(Reply),
    Error(Failure),
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Reply {
    Command {
        module: String,
        action: String,
        payload: Value,
        #[serde(default)]
        labels: Labels,
    },
    Choices {
        modules: Vec<String>,
    },
    Answer {
        text: String,
    },
}

#[derive(Deserialize)]
pub struct Failure {
    kind: FailureKind,
    message: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum FailureKind {
    Unavailable,
    Failed,
}

impl Outcome {
    pub fn into_result(self) -> Result<Interpretation, PortError> {
        match self {
            Outcome::Reply(Reply::Command {
                module,
                action,
                payload,
                labels,
            }) => Ok(Interpretation::Command(Draft {
                command: Command::new(module, action, payload),
                labels,
            })),
            Outcome::Reply(Reply::Choices { modules }) => Ok(Interpretation::Choices(modules)),
            Outcome::Reply(Reply::Answer { text }) => Ok(Interpretation::Answer(text)),
            Outcome::Error(Failure {
                kind: FailureKind::Unavailable,
                message,
            }) => Err(PortError::Unavailable(message)),
            Outcome::Error(Failure {
                kind: FailureKind::Failed,
                message,
            }) => Err(PortError::Failed(message)),
        }
    }
}
