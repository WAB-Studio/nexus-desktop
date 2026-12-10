//! RF-54: a transcribed meeting's English words become WordBook cards with the sentence as said (fake Claude, fake
//! WordBook): Spanish turns and words already in WordBook are left out, a word Claude places in the wrong sentence
//! is dropped, and accepting a card twice saves it once.

mod common;

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use nexus_lib::core::command::Command;
use nexus_lib::core::outbox::Outbox;
use nexus_lib::modules;
use nexus_lib::modules::meetings::model::Turn;
use nexus_lib::modules::meetings::word_cards::WordCards;
use nexus_lib::modules::meetings::words;
use nexus_lib::modules::wordbook;
use nexus_lib::ports::extractor::Extractor;
use nexus_lib::ports::{ModuleConnector, PortError};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use uuid::Uuid;

const SAID: &str = "We need to leverage the backlog before the deadline, so it is our priority.";

struct FakeClaude(Mutex<String>);

#[async_trait]
impl Extractor for FakeClaude {
    async fn extract(&self, _: &str, text: &str, _: &Value) -> Result<Value, PortError> {
        *self.0.lock().unwrap() = text.to_string();
        let word = |word: &str, as_said: &str, sentence: usize| {
            json!({
                "word": word, "as_said": as_said, "sentence": sentence, "translations": ["traducción"],
                "definition": "A definition.", "sentence_translation": "Una traducción."
            })
        };
        Ok(json!({ "words": [
            word("leverage", "leverage", 0),
            word("backlog", "backlog", 0),
            word("quarter", "quarter", 0),
            word("priority", "priority", 9),
            word("Leverage", "leverage", 0),
        ]}))
    }
}

/// Knows "backlog"; counts the saves.
#[derive(Default)]
struct FakeWordBook(AtomicUsize);

#[async_trait]
impl ModuleConnector for FakeWordBook {
    fn module(&self) -> &'static str {
        wordbook::ID
    }

    async fn execute(&self, _: &Command) -> Result<Value, PortError> {
        self.0.fetch_add(1, Ordering::SeqCst);
        Ok(json!({}))
    }

    async fn query(&self, tool: &str, arguments: Value) -> Result<Value, PortError> {
        assert_eq!(tool, "get_word");
        Ok(if arguments["word"] == "backlog" {
            json!({ "word": "backlog" })
        } else {
            Value::Null
        })
    }
}

fn turn(ordinal: u32, text: &str) -> Turn {
    Turn {
        ordinal,
        channel: Some(0),
        speaker_label: "ch0:speaker_0".into(),
        start_ms: 0,
        end_ms: 1,
        text: text.into(),
        confidence: None,
    }
}

#[test]
fn meeting_words_reach_wordbook_once_with_the_sentence_as_said() {
    let meeting = Uuid::new_v4();
    let turns = [
        turn(0, &format!("  {SAID}  ")),
        turn(
            1,
            "Necesitamos terminar el informe trimestral antes del viernes por favor.",
        ),
        turn(2, "Okay."),
    ];
    let claude = FakeClaude(Mutex::default());
    let wordbook = Arc::new(FakeWordBook::default());
    let cards = block_on(words::pick(meeting, &turns, &claude, wordbook.as_ref())).unwrap();

    let read = claude.0.lock().unwrap().clone();
    assert!(
        read.contains(SAID) && !read.contains("trimestral"),
        "{read}"
    );
    assert_eq!(cards.len(), 1, "{cards:?}");
    assert_eq!(
        (cards[0].word.as_str(), cards[0].sentence.as_str()),
        ("leverage", SAID)
    );

    let dir = std::env::temp_dir().join(format!("nexus-test-{}", Uuid::new_v4()));
    let inbox = WordCards::new(&dir);
    inbox.add(meeting, cards.clone()).unwrap();
    inbox.add(meeting, cards).unwrap();
    assert_eq!(inbox.list().len(), 1);
    assert!(inbox.picked(meeting));

    let card = inbox.find(meeting, "leverage").unwrap();
    let registry = modules::registry(&dir);
    assert!(
        registry
            .card(card.command().into())
            .unwrap()
            .missing
            .is_empty()
    );
    let outbox = Outbox::new(common::temp_store());
    outbox.connect(wordbook.clone());
    block_on(outbox.confirm(&card.command())).unwrap();
    block_on(outbox.confirm(&inbox.find(meeting, "leverage").unwrap().command())).unwrap();
    assert_eq!(wordbook.0.load(Ordering::SeqCst), 1);

    inbox.take(meeting, "leverage").unwrap();
    assert!(inbox.list().is_empty());
    let _ = std::fs::remove_dir_all(dir);
}
