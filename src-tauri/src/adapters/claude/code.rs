//! The PC's Claude Code itself (RF-40): its version, what each model family means in it today, and its update.

use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::protocol::CodeRequest;
use super::{ClaudeInterpreter, process};
use crate::ports::PortError;

/// What every model picker offers, by Claude Code's own aliases: which version each one is, it says.
const FAMILIES: [&str; 4] = ["haiku", "sonnet", "opus", "fable"];
const READ_TIMEOUT: Duration = Duration::from_secs(30);
/// It downloads some 300 MB.
const UPDATE_TIMEOUT: Duration = Duration::from_secs(20 * 60);

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Model {
    pub family: &'static str,
    /// `5.6`; `None` when Claude Code didn't say.
    pub version: Option<String>,
}

/// What the sidecar answers.
#[derive(Default, Deserialize)]
pub struct Code {
    pub version: String,
    pub models: Vec<Offered>,
}

#[derive(Deserialize)]
pub struct Offered {
    /// An alias, or an explicit id for an old version.
    pub value: String,
    pub id: String,
}

fn parts(model: &str) -> impl Iterator<Item = &str> {
    model.split(|c: char| !c.is_ascii_alphanumeric())
}

/// The family of a model: an alias, or an explicit id an older Nexus saved.
pub fn family(model: &str) -> Option<&'static str> {
    FAMILIES
        .into_iter()
        .find(|family| parts(model).any(|part| part == *family))
}

/// The four families, each with the version its alias means in `offered`.
pub fn models(offered: &[Offered]) -> Vec<Model> {
    let version = |family: &str| {
        let id = &offered.iter().find(|model| model.value == family)?.id;
        // `claude-opus-5-6` is 5.6; a date after it (`-20251001`) isn't part of the version.
        let version: Vec<_> = parts(id)
            .skip_while(|part| *part != family)
            .skip(1)
            .take_while(|part| part.len() < 3 && part.parse::<u8>().is_ok())
            .collect();
        (!version.is_empty()).then(|| version.join("."))
    };
    FAMILIES
        .into_iter()
        .map(|family| Model {
            family,
            version: version(family),
        })
        .collect()
}

impl ClaudeInterpreter {
    pub async fn read_code(&self) -> Result<Code, PortError> {
        self.code("read", READ_TIMEOUT).await
    }

    /// Updates it, then reads it again.
    pub async fn update_code(&self) -> Result<Code, PortError> {
        self.code("update", UPDATE_TIMEOUT).await
    }

    async fn code(&self, claude_code: &str, limit: Duration) -> Result<Code, PortError> {
        if !self.reachable.load(Ordering::Relaxed) {
            return Err(PortError::Unavailable(
                "Claude is unreachable (test scenario)".into(),
            ));
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let request = CodeRequest { id, claude_code };
        let (node, script) = (&self.node, &self.script);
        let output = process::ask(&self.code, node, script, id, &request, limit, &mut |_| {})
            .await?
            .into_output()?;
        serde_json::from_value(output).map_err(|e| PortError::Failed(e.to_string()))
    }
}
