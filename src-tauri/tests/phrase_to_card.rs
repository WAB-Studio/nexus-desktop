//! Test plan, flow 1: phrase → typed command → schema validation → card.

use async_trait::async_trait;
use nexus_lib::core::command::Command;
use nexus_lib::core::module::{ActionSpec, ModuleSpec, ModuleView};
use nexus_lib::core::propose::{ProposeError, propose_card};
use nexus_lib::core::registry::{CommandError, ModuleRegistry};
use nexus_lib::ports::{Interpreter, PortError};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

/// Fake interpreter: always returns the same payload for `test.expense`.
struct FakeInterpreter(Value);

#[async_trait]
impl Interpreter for FakeInterpreter {
    async fn interpret(&self, _: &str, _: &[&ModuleSpec]) -> Result<Command, PortError> {
        Ok(Command::new("test", "expense", self.0.clone()))
    }
}

fn registry() -> ModuleRegistry {
    let mut registry = ModuleRegistry::default();
    registry.register(ModuleSpec {
        id: "test",
        actions: vec![ActionSpec {
            name: "expense",
            schema: json!({
                "type": "object",
                "properties": {
                    "description": { "type": "string" },
                    "amount": { "type": "integer", "minimum": 1 }
                },
                "required": ["description", "amount"],
                "additionalProperties": false
            }),
        }],
        rules: "",
        view: ModuleView::Native,
        enabled_by_default: true,
    });
    registry
}

fn propose(
    registry: &ModuleRegistry,
    payload: Value,
) -> Result<nexus_lib::core::command::Card, ProposeError> {
    block_on(propose_card(
        "41000 lunch",
        &FakeInterpreter(payload),
        registry,
    ))
}

#[test]
fn valid_phrase_becomes_card() {
    let card = propose(
        &registry(),
        json!({ "amount": 41000, "description": "lunch" }),
    )
    .unwrap();

    assert_eq!(card.command.module, "test");
    let fields: Vec<_> = card
        .fields
        .iter()
        .map(|f| (f.name.as_str(), &f.value))
        .collect();
    assert_eq!(
        fields,
        [("description", &json!("lunch")), ("amount", &json!(41000))]
    );
}

#[test]
fn invalid_command_is_rejected() {
    let mut registry = registry();
    let rejected = propose(
        &registry,
        json!({ "amount": "a lot", "description": "lunch" }),
    );
    assert!(matches!(
        rejected,
        Err(ProposeError::Invalid(CommandError::InvalidPayload(_)))
    ));

    registry.set_enabled("test", false).unwrap();
    let off = propose(
        &registry,
        json!({ "amount": 41000, "description": "lunch" }),
    );
    assert!(matches!(
        off,
        Err(ProposeError::Invalid(CommandError::ModuleOff(_)))
    ));
}
