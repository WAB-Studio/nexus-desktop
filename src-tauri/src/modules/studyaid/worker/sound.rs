//! What is to say, to hear or to get ready: the voice does it, and what this PC cannot is nothing.

use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde_json::{Value, json};

use super::{Item, Kind, Worker};
use crate::ports::PortError;

/// The result of what this PC cannot do, of those that have one.
pub(super) fn cannot(kind: Kind) -> Option<Value> {
    match kind {
        Kind::Say => Some(json!({ "kind": "say", "sounds": null })),
        Kind::Hear => Some(json!({ "kind": "hear", "heard": null })),
        Kind::Agent | Kind::Prepare => None,
    }
}

impl Worker {
    /// What came of anything but an agent's task: nothing, when this PC cannot.
    pub(super) async fn sound(&self, item: Item) -> Value {
        let told = |what: &str, error: PortError| {
            log::info!("studyAid: this PC did not {what} it: {error}");
        };
        match item {
            Item::Say(say) => {
                let said = self.voice.say(&self.backend, say).await;
                let sounds = said.map_err(|e| told("say", e)).ok();
                let sounds = sounds.map(|sounds| {
                    let sounds = sounds.iter().map(|sound| BASE64.encode(sound));
                    sounds.collect::<Vec<_>>()
                });
                json!({ "kind": "say", "sounds": sounds })
            }
            Item::Hear(block) => {
                let heard = self.voice.hear(block).await;
                json!({ "kind": "hear", "heard": heard.map_err(|e| told("hear", e)).ok() })
            }
            Item::Agent { .. } => unreachable!("it is the runner's"),
            Item::Prepare { what } => {
                let ready = match what {
                    Kind::Say => self.voice.prepare_to_say().await,
                    Kind::Hear => self.voice.prepare_to_hear().await,
                    _ => {
                        self.whose(Duration::ZERO).await;
                        Ok(())
                    }
                };
                if let Err(e) = ready {
                    told("prepare", e);
                }
                json!({ "kind": "prepare" })
            }
        }
    }
}
