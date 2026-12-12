use std::sync::RwLock;

use serde::{Deserialize, Serialize};

use super::command::{Card, Draft};
use super::pasted as pasted_text;
use super::quoted;
use super::registry::{CommandError, ModuleRegistry};
use crate::ports::{Answer, Image, Interpretation, Interpreter, PortError};

/// What the bar shows after a phrase.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
// Made once per phrase and serialized straight away: boxing the card would save nothing.
#[allow(clippy::large_enum_variant)]
pub enum BarReply {
    Card {
        card: Card,
    },
    /// RF-04: Claude doesn't know the module; the user picks one and the phrase goes again.
    Choices {
        modules: Vec<String>,
    },
    /// RF-05: a read-only answer, never a card.
    Answer(Answer),
}

/// RF-03: the bar's last phrase and the text answer it got, so a follow-up keeps its context.
#[derive(Debug, Clone, Deserialize)]
pub struct Exchange {
    pub phrase: String,
    pub answer: String,
}

impl Exchange {
    /// What Claude reads for `text`, said right after this exchange.
    pub fn follow_up(&self, text: &str) -> String {
        format!(
            "Earlier the user said: {}
You answered: {}
Now the user says: {text}",
            self.phrase, self.answer
        )
    }
}

/// Reaches the UI as `{ code, detail }`; the UI translates the `code`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum ProposeError {
    /// No Claude session or no internet: the bar says so and keeps the phrase; nothing is saved (RF-38).
    #[error("unavailable: {0}")]
    Unavailable(String),
    /// No internet at all (the bar also tells it from `navigator.onLine`).
    #[error("offline")]
    Offline,
    #[error("interpreter failed: {0}")]
    InterpreterFailed(String),
    /// Signed out of Nexus (RNF-05): the bar sends the person to the sign-in instead.
    #[error("sign in to Nexus first")]
    SignInRequired,
    #[serde(untagged)]
    #[error(transparent)]
    Invalid(#[from] CommandError),
}

impl From<PortError> for ProposeError {
    fn from(error: PortError) -> Self {
        match error {
            PortError::Unavailable(detail) => Self::Unavailable(detail),
            PortError::Failed(detail)
            | PortError::SignInRequired(detail)
            | PortError::Refused { detail, .. } => Self::InterpreterFailed(detail),
        }
    }
}

/// What Claude reads besides the phrase. RF-40: a phrase clearly for a module that is off is answered as such,
/// never saved to another app.
fn context(text: &str, off: &[&str]) -> String {
    let mut text = text.to_string();
    if !off.is_empty() {
        text += &format!(
            "\n(Turned off in Nexus: {}. If the phrase is clearly for one of them, answer that it is turned off \
             in Settings › Apps, instead of using another module.)",
            off.join(", ")
        );
    }
    text
}

/// RF-02, RF-03, RF-05: phrase → typed command (Claude) → schema validation → card, or a question's answer, whose
/// text `piece` gets as it is written. `current` is the card being corrected by text; `module` is the one the user
/// picked from the choices. RF-49: `image`, a receipt's photo, is read with the phrase; `pasted`, a long text pasted
/// with it (already in `text` as its numbered block), is where a note's `body_lines` are copied from (RF-70).
// Each argument is a part of the request the bar sent; grouping them in a struct would only rename them.
#[allow(clippy::too_many_arguments)]
pub async fn propose(
    text: &str,
    image: Option<&Image>,
    pasted: Option<&str>,
    current: Option<Draft>,
    module: Option<&str>,
    interpreter: &dyn Interpreter,
    registry: &RwLock<ModuleRegistry>,
    piece: &(dyn Fn(&str) + Send + Sync),
) -> Result<BarReply, ProposeError> {
    // Cloned so the registry is never locked while Claude thinks.
    let (modules, off) = {
        let registry = registry.read().unwrap();
        let off: Vec<&str> = registry
            .list()
            .into_iter()
            .filter(|m| !m.enabled)
            .map(|m| m.id)
            .collect();
        match module {
            Some(id) => (vec![registry.enabled_module(id)?.clone()], Vec::new()),
            None => (registry.enabled().into_iter().cloned().collect(), off),
        }
    };
    let asked = context(text, &off);
    // RF-04: a pick is the decision; the same "which app?" can't come back (only that module is offered).
    let picked = current.is_none().then_some(module).flatten();
    let interpretation = interpreter
        .interpret(
            &asked,
            image,
            current.as_ref(),
            &modules,
            picked.is_some(),
            piece,
        )
        .await?;
    // RF-04: a pick is the decision. Claude going back on it (another app's command, the same question again)
    // would save the phrase where the person said not to, or loop; it is told as not understood instead.
    if let Some(picked) = picked {
        let other = match &interpretation {
            Interpretation::Command(draft) => draft.command.module != picked,
            Interpretation::Choices(_) => true,
            Interpretation::Answer(_) => false,
        };
        if other {
            return Err(ProposeError::InterpreterFailed(format!(
                "Claude didn't keep to the picked {picked} module"
            )));
        }
    }
    Ok(match interpretation {
        Interpretation::Command(mut draft) => {
            // A corrected card is still the same command for the outbox, about the same thing: a payload's `id`
            // (an Inbox delivery) never changes with a correction.
            if let Some(current) = &current {
                draft.command.id = current.command.id;
                if let (Some(old), Some(new)) = (
                    current.command.payload.get("id"),
                    draft.command.payload.get_mut("id"),
                ) {
                    *new = old.clone();
                }
            }
            pasted_text::resolve(&mut draft.command.payload, pasted)?;
            let registry = registry.read().unwrap();
            let schema = registry.schema(&draft.command.module, &draft.command.action)?;
            // A quote across lines of the pasted text is found in the text itself, without its line numbers.
            let quotable = match pasted {
                Some(pasted) => format!("{text}\n{pasted}"),
                None => text.to_string(),
            };
            quoted::drop_unquoted(&mut draft, schema, &quotable, current.as_ref());
            BarReply::Card {
                card: registry.card(draft)?,
            }
        }
        Interpretation::Choices(modules) => BarReply::Choices { modules },
        Interpretation::Answer(mut answer) => {
            // A link only to a module that was offered: one that is off has no view to open.
            answer
                .sources
                .retain(|s| modules.iter().any(|m| m.id == s.module));
            BarReply::Answer(answer)
        }
    })
}
