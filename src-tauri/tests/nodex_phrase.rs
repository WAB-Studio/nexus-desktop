//! Test plan, flow 1 for Nodex: a phrase through the fake interpreter becomes a valid Nodex card, and every action
//! reaches a Nodex tool (RF-16, RF-17, RF-18).

use std::sync::RwLock;

use async_trait::async_trait;
use nexus_lib::core::command::{Command, Draft};
use nexus_lib::core::module::ModuleSpec;
use nexus_lib::core::propose::{BarReply, propose};
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::modules::nodex;
use nexus_lib::ports::{Interpretation, Interpreter, PortError};
use serde_json::json;
use tauri::async_runtime::block_on;

struct FakeInterpreter(Command);

#[async_trait]
impl Interpreter for FakeInterpreter {
    async fn interpret(
        &self,
        _: &str,
        _: Option<&Draft>,
        modules: &[ModuleSpec],
    ) -> Result<Interpretation, PortError> {
        assert!(modules[0].rules.contains("Card numbers"));
        Ok(Interpretation::Command(self.0.clone().into()))
    }
}

#[test]
fn nodex_phrases_become_cards() {
    let mut registry = ModuleRegistry::default();
    registry.register(nodex::spec(nodex::DEFAULT_RULES.into()));
    let registry = RwLock::new(registry);
    let ask = |text: &str, action: &str, payload| {
        let command = Command::new(nodex::ID, action, payload);
        block_on(propose(
            text,
            None,
            None,
            &FakeInterpreter(command),
            &registry,
        ))
    };

    let reply = ask(
        "nota en compras: teclado Keychron K2, 89 USD en Amazon",
        "note",
        json!({ "title": "Teclado", "folder": "Compras", "body": "Keychron K2: 89 USD (Amazon)." }),
    );
    let Ok(BarReply::Card { card }) = reply else {
        panic!("expected a card: {reply:?}");
    };
    let fields: Vec<_> = card.fields.iter().map(|f| f.name.as_str()).collect();
    assert_eq!(fields, ["title", "folder", "body"]);

    for (text, action, payload) in [
        (
            "diario: hoy terminé el módulo de Nodex",
            "journal",
            json!({ "text": "Terminé el módulo de Nodex." }),
        ),
        (
            "en la nota Teclado agrega que llegó el martes",
            "edit",
            json!({ "note": "Teclado", "passage": "Keychron K2: 89 USD (Amazon).", "replacement": "Keychron K2: 89 USD (Amazon).\nLlegó el martes." }),
        ),
    ] {
        assert!(matches!(
            ask(text, action, payload),
            Ok(BarReply::Card { .. })
        ));
    }
    // A journal entry is one line.
    assert!(ask("diario", "journal", json!({ "text": "uno\ndos" })).is_err());

    for action in nodex::spec(String::new()).actions {
        assert!(nodex::TOOLS.actions.iter().any(|(a, _)| *a == action.name));
    }
}
