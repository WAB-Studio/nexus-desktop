//! JSON lines with the sidecar: one `Request` per stdin line, one `Response` per stdout line.
//! Mirrors `sidecar/claude/src/protocol.ts`.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::core::command::{Command, Draft, Labels};
use crate::core::module::ModuleSpec;
use crate::ports::{Answer, Image, Interpretation, PortError};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Request<'a> {
    pub id: u64,
    pub text: &'a str,
    /// A receipt's photo read with the phrase (RF-49).
    pub image: Option<&'a Image>,
    pub model: &'a str,
    pub modules: Vec<Module<'a>>,
    pub current: Option<&'a Draft>,
    pub mcp_servers: &'a [McpServer],
    /// The module was picked from the choices (RF-04): it is the only one offered.
    pub picked: bool,
    /// The UI language (`es`, `en`): the card's notes are written in it.
    pub language: &'a str,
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

/// A text for Claude to read and answer in the shape of `schema` (meetings, RF-29, RF-32).
#[derive(Serialize)]
pub struct ExtractRequest<'a> {
    pub id: u64,
    pub model: &'a str,
    /// `low`, `medium` or `high` (Meetings settings › Summaries).
    pub effort: &'a str,
    pub extract: Extract<'a>,
}

#[derive(Serialize)]
pub struct Extract<'a> {
    pub instructions: &'a str,
    pub text: &'a str,
    pub schema: &'a Value,
}

/// The meeting copilot (RF-44): a prompt answered as a stream of `Chunk`s and then the whole text, or `warm`,
/// which starts Claude ahead of the first question and answers at once.
#[derive(Serialize)]
pub struct CopilotRequest<'a> {
    pub id: u64,
    pub model: &'a str,
    pub copilot: Copilot<'a>,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Copilot<'a> {
    Ask { prompt: &'a str },
    Warm,
}

/// A conversation turn (RF-61): answered with `Chunk`s of the reply's `text`, then the whole reply as `Output`.
#[derive(Serialize)]
pub struct ChatRequest<'a> {
    pub id: u64,
    pub model: &'a str,
    pub chat: Chat<'a>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Chat<'a> {
    pub system: &'a str,
    pub prompt: &'a str,
    pub schema: &'a Value,
    pub mcp_servers: &'a [McpServer],
}

/// RF-40: the PC's Claude Code, `read` or `update`.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeRequest<'a> {
    pub id: u64,
    pub claude_code: &'a str,
}

/// A module's read-only tools, served by Nexus on 127.0.0.1 (`adapters::mcp::reads`), that Claude may call to
/// answer questions (RF-05). `token` is that local server's key, never the session's.
#[derive(Debug, Clone, Serialize)]
pub struct McpServer {
    pub name: String,
    pub url: String,
    pub token: String,
}

/// Stops the phrase with that request id (Esc in the bar).
#[derive(Serialize)]
pub struct Cancel {
    pub cancel: u64,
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
    /// The answer to an `ExtractRequest` or a `ChatRequest`, or the copilot's whole text.
    Output(Value),
    /// A piece of an answer's text (the bar's or the copilot's); the outcome still follows.
    Chunk(String),
    /// RF-74: Claude calls a tool; the outcome still follows.
    Step(Step),
    Error(Failure),
}

/// RF-74: a tool Claude calls while it handles a bar phrase, shown in the bar as what it is doing. `target` is what
/// `open` opens, for the bar only: never logged (RNF-11).
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Step {
    pub tool: String,
    #[serde(default)]
    pub target: Option<String>,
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
        #[serde(default)]
        notes: Labels,
    },
    Choices {
        modules: Vec<String>,
    },
    Answer(Answer),
}

#[derive(Deserialize)]
pub struct Failure {
    kind: FailureKind,
    /// A snake_case code from the sidecar's `reason.ts`, never error text (RNF-11).
    code: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum FailureKind {
    Unavailable,
    Failed,
}

impl Outcome {
    /// The sidecar itself says Claude can't be reached: the process is restarted next time.
    pub fn is_unavailable(&self) -> bool {
        matches!(
            self,
            Outcome::Error(Failure {
                kind: FailureKind::Unavailable,
                ..
            })
        )
    }

    /// Why the sidecar couldn't answer, if it couldn't.
    pub fn failure(&self) -> Option<&str> {
        match self {
            Outcome::Error(failure) => Some(&failure.code),
            _ => None,
        }
    }

    pub fn into_result(self) -> Result<Interpretation, PortError> {
        match self {
            Outcome::Reply(Reply::Command {
                module,
                action,
                payload,
                labels,
                notes,
            }) => Ok(Interpretation::Command(Draft {
                command: Command::new(module, action, payload),
                labels,
                notes,
            })),
            Outcome::Reply(Reply::Choices { modules }) => Ok(Interpretation::Choices(modules)),
            Outcome::Reply(Reply::Answer(answer)) => Ok(Interpretation::Answer(answer)),
            Outcome::Output(_) | Outcome::Chunk(_) | Outcome::Step(_) => {
                Err(PortError::Failed("an output instead of a reply".into()))
            }
            Outcome::Error(failure) => Err(failure.into()),
        }
    }

    pub fn into_output(self) -> Result<Value, PortError> {
        match self {
            Outcome::Output(output) => Ok(output),
            Outcome::Reply(_) | Outcome::Chunk(_) | Outcome::Step(_) => {
                Err(PortError::Failed("a reply instead of an output".into()))
            }
            Outcome::Error(failure) => Err(failure.into()),
        }
    }
}

impl From<Failure> for PortError {
    fn from(failure: Failure) -> Self {
        match failure.kind {
            FailureKind::Unavailable => PortError::Unavailable(failure.code),
            FailureKind::Failed => PortError::Failed(failure.code),
        }
    }
}
