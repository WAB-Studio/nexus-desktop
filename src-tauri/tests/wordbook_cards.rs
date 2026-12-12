//! Test plan, flow 1 for WordBook: a phrase and a selected word with its sentence go through the fake interpreter
//! and become valid WordBook cards (RF-25, RF-26); a sentence the person didn't give is dropped.

use std::sync::RwLock;

use async_trait::async_trait;
use nexus_lib::core::command::{Command, Draft};
use nexus_lib::core::module::ModuleSpec;
use nexus_lib::core::propose::{BarReply, propose};
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::modules::wordbook::{self, lookup};
use nexus_lib::ports::selection::Selection;
use nexus_lib::ports::{Image, Interpretation, Interpreter, PortError};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

/// Answers with `payload`, after checking the phrase says what it must.
struct FakeInterpreter {
    expects: &'static str,
    payload: Value,
}

#[async_trait]
impl Interpreter for FakeInterpreter {
    async fn interpret(
        &self,
        text: &str,
        _: Option<&Image>,
        _: Option<&Draft>,
        modules: &[ModuleSpec],
        _: bool,
        _: &(dyn for<'a> Fn(&'a str) + Send + Sync),
    ) -> Result<Interpretation, PortError> {
        assert!(text.contains(self.expects), "{text}");
        assert!(modules[0].rules.contains("dictionary form"));
        Ok(Interpretation::Command(
            Command::new(wordbook::ID, "save", self.payload.clone()).into(),
        ))
    }
}

#[test]
fn wordbook_lookups_become_cards() {
    let mut registry = ModuleRegistry::default();
    registry.register(wordbook::spec(wordbook::DEFAULT_RULES.into()));
    let registry = RwLock::new(registry);
    let ask = |text: &str, expects, payload| {
        block_on(propose(
            text,
            None,
            None,
            None,
            Some(wordbook::ID),
            &FakeInterpreter { expects, payload },
            &registry,
            &|_| {},
        ))
    };

    // RF-25: typed in the bar, Claude brings the translations and the definition.
    let reply = ask(
        "busca serendipity y guárdala",
        "serendipity",
        json!({
            "word": "serendipity",
            "translations": ["serendipia", "casualidad afortunada"],
            "definition": "Finding something good without looking for it."
        }),
    );
    let Ok(BarReply::Card { card }) = reply else {
        panic!("expected a card: {reply:?}");
    };
    let fields: Vec<_> = card.fields.iter().map(|f| f.name.as_str()).collect();
    assert_eq!(fields, ["word", "translations", "definition"]);

    // RF-26: a sentence Claude made up, not one the person gave, never reaches the card (nor its translation).
    let reply = ask(
        "busca serendipity y guárdala",
        "serendipity",
        json!({
            "word": "serendipity",
            "translations": ["serendipia"],
            "sentence": "It was pure serendipity that we met.",
            "sentenceTranslation": "Fue pura serendipia que nos conociéramos."
        }),
    );
    let Ok(BarReply::Card { card }) = reply else {
        panic!("expected a card: {reply:?}");
    };
    let fields: Vec<_> = card.fields.iter().map(|f| f.name.as_str()).collect();
    assert_eq!(fields, ["word", "translations"]);

    // RF-26: "ran" selected in the middle of a paragraph; the sentence is cut out of the text around it.
    let selection = Selection {
        text: "ran".into(),
        before: "It was late, about 5 p.m.\r\nThe bus was leaving. She ".into(),
        after: " to the station before the doors closed! Then she sat down.".into(),
    };
    let read = "She ran to the station before the doors closed!";
    assert_eq!(lookup::sentence(&selection).as_deref(), Some(read));
    let phrase = lookup::phrase(&selection).unwrap();
    let saved = json!({
        "word": "run",
        "translations": ["correr"],
        "definition": "To move fast on foot.",
        "sentence": read,
        "sentenceTranslation": "Corrió a la estación antes de que se cerraran las puertas."
    });
    let reply = ask(&phrase, read, saved.clone());
    let Ok(BarReply::Card { card }) = reply else {
        panic!("expected a card: {reply:?}");
    };
    assert_eq!(card.command.payload["sentence"], read);

    // A sentence is only kept with its translation, and a word is never a whole sentence.
    let mut untranslated = saved.clone();
    untranslated
        .as_object_mut()
        .unwrap()
        .remove("sentenceTranslation");
    assert!(ask(&phrase, read, untranslated).is_err());
    let mut long = saved;
    long["word"] = json!("she ran to the station quickly");
    assert!(ask(&phrase, read, long).is_err());

    // Nothing around the selection (the copy fallback): the word alone.
    let copied = Selection {
        text: " eerie\n".into(),
        ..Selection::default()
    };
    assert_eq!(lookup::sentence(&copied), None);
    assert_eq!(
        lookup::phrase(&copied).as_deref(),
        Some("Look up \"eerie\" and save it.")
    );
}
