//! Plan de pruebas, flujo 1: frase → comando tipado → validación de esquema → tarjeta.

use async_trait::async_trait;
use nexus_lib::core::command::Command;
use nexus_lib::core::module::{ActionSpec, ModuleSpec, ModuleView};
use nexus_lib::core::propose::{ProposeError, propose_card};
use nexus_lib::core::registry::{CommandError, ModuleRegistry};
use nexus_lib::ports::{Interpreter, PortError};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

/// Intérprete falso: siempre devuelve el mismo payload para `prueba.gasto`.
struct FakeInterpreter(Value);

#[async_trait]
impl Interpreter for FakeInterpreter {
    async fn interpret(&self, _: &str, _: &[&ModuleSpec]) -> Result<Command, PortError> {
        Ok(Command::new("prueba", "gasto", self.0.clone()))
    }
}

fn registry() -> ModuleRegistry {
    let mut registry = ModuleRegistry::default();
    registry.register(ModuleSpec {
        id: "prueba",
        actions: vec![ActionSpec {
            name: "gasto",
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
        "41000 almuerzo",
        &FakeInterpreter(payload),
        registry,
    ))
}

#[test]
fn una_frase_valida_sale_como_tarjeta() {
    let card = propose(
        &registry(),
        json!({ "amount": 41000, "description": "almuerzo" }),
    )
    .unwrap();

    assert_eq!(card.command.module, "prueba");
    let fields: Vec<_> = card
        .fields
        .iter()
        .map(|f| (f.name.as_str(), &f.value))
        .collect();
    assert_eq!(
        fields,
        [
            ("description", &json!("almuerzo")),
            ("amount", &json!(41000))
        ]
    );
}

#[test]
fn un_comando_invalido_se_rechaza() {
    let mut registry = registry();
    let rejected = propose(
        &registry,
        json!({ "amount": "mucho", "description": "almuerzo" }),
    );
    assert!(matches!(
        rejected,
        Err(ProposeError::Invalid(CommandError::InvalidPayload(_)))
    ));

    registry.set_enabled("prueba", false).unwrap();
    let off = propose(
        &registry,
        json!({ "amount": 41000, "description": "almuerzo" }),
    );
    assert!(matches!(
        off,
        Err(ProposeError::Invalid(CommandError::ModuleOff(_)))
    ));
}
