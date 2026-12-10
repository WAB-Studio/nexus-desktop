//! What Claude is asked during a meeting (RF-44), and its streamed answer. One call per question: Claude both
//! confirms that the line asks me something (or answers `SKIP`) and writes the answer, so the chime and the first
//! words come together, without a second round trip.

use crate::ports::PortError;
use crate::ports::assistant::Assistant;

/// Claude's whole answer when the line doesn't ask me anything.
const SKIP: &str = "SKIP";
/// The transcript's end that goes to Claude: enough for the context, short enough to answer fast.
pub const TRANSCRIPT_CHARS: usize = 12_000;

/// The prompt for a line someone else said that may ask me something.
pub fn question_prompt(transcript: &str, line: &str, me: &str) -> String {
    format!(
        "Live transcript so far:\n{transcript}\n\nThe last line, said by someone else: \"{line}\"\n\n\
         The user is \"Me\" in the transcript and is called {me}. If that line does not ask {me} a question or \
         request something from {me} (by name, as \"you\", or plainly expecting {me} to answer), or it only ends \
         with a tag such as \"¿no?\" or \"right?\", reply exactly {SKIP} and nothing else. Otherwise reply only \
         with a short answer {me} could say, based on the transcript."
    )
}

/// The prompt for my own question about the meeting.
pub fn ask_prompt(transcript: &str, question: &str) -> String {
    format!(
        "Live transcript so far:\n{transcript}\n\nThe user asks about this meeting: \"{question}\"\n\
         Answer in the language of the question."
    )
}

/// Streams Claude's answer to `prompt`; `shown` sees the text so far each time it grows, once it is clear it isn't
/// `SKIP` (only a `may_skip` prompt can be). `None`: Claude said the line asks nothing.
pub async fn answer(
    assistant: &dyn Assistant,
    prompt: &str,
    may_skip: bool,
    shown: &mut (dyn FnMut(&str) + Send),
) -> Result<Option<String>, PortError> {
    let mut so_far = String::new();
    // Whether it is an answer, once enough of it came to tell.
    let mut real: Option<bool> = (!may_skip).then_some(true);
    let mut chunk = |piece: &str| {
        so_far.push_str(piece);
        let text = so_far.trim_start();
        if real.is_none() && (text.len() >= SKIP.len() || !SKIP.starts_with(text)) {
            real = Some(!text.starts_with(SKIP));
        }
        if real == Some(true) {
            shown(text);
        }
    };
    let whole = assistant.stream(prompt, &mut chunk).await?;
    let whole = whole.trim();
    if real == Some(false) || (real.is_none() && whole.starts_with(SKIP)) {
        return Ok(None);
    }
    shown(whole);
    Ok(Some(whole.to_string()))
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use async_trait::async_trait;

    use super::*;

    /// The fake interpreter: answers in pieces, a few ms apart, as Claude streams.
    struct Fake(&'static [&'static str]);

    #[async_trait]
    impl Assistant for Fake {
        async fn stream(
            &self,
            _prompt: &str,
            chunk: &mut (dyn for<'a> FnMut(&'a str) + Send),
        ) -> Result<String, PortError> {
            for piece in self.0 {
                tokio::time::sleep(Duration::from_millis(5)).await;
                chunk(piece);
            }
            Ok(self.0.concat())
        }

        async fn warm(&self) {}
    }

    #[test]
    fn streams_an_answer_and_drops_a_skip() {
        tauri::async_runtime::block_on(async {
            let start = Instant::now();
            let mut first: Option<Duration> = None;
            let mut seen = Vec::new();
            let fake = Fake(&["Sí", ", el 18", " queda bien."]);
            let mut shown = |text: &str| {
                first.get_or_insert(start.elapsed());
                seen.push(text.to_string());
            };
            let said = answer(&fake, "prompt", true, &mut shown).await.unwrap();
            assert_eq!(said.as_deref(), Some("Sí, el 18 queda bien."));
            assert_eq!(seen.first().map(String::as_str), Some("Sí"));
            // The pipeline adds nothing to Claude's first words: they show as the first piece that tells them
            // from SKIP arrives (RF-44; measured with the fake, the real wait is Claude's).
            let first = first.unwrap();
            println!("first words after {first:?} with the fake");
            assert!(first < Duration::from_millis(500));

            let mut nothing = |text: &str| assert!(text.is_empty(), "a SKIP is never shown");
            let skip = Fake(&["SK", "IP"]);
            assert_eq!(
                answer(&skip, "prompt", true, &mut nothing).await.unwrap(),
                None
            );
        });
    }
}
