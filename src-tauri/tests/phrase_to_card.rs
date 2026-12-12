//! Test plan, flow 1: phrase → typed command → schema validation → card, plus the other two
//! replies of the bar (choices and answers).

use std::sync::RwLock;

use async_trait::async_trait;
use nexus_lib::core::command::{Command, Draft};
use nexus_lib::core::module::{ActionSpec, ModuleSpec, ModuleView};
use nexus_lib::core::propose::{BarReply, ProposeError, propose};
use nexus_lib::core::registry::{CommandError, ModuleRegistry};
use nexus_lib::ports::{Answer, Image, Interpretation, Interpreter, PortError, Source};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

/// Fake interpreter: always gives the same interpretation.
struct FakeInterpreter(Interpretation);

#[async_trait]
impl Interpreter for FakeInterpreter {
    async fn interpret(
        &self,
        _: &str,
        _: Option<&Image>,
        _: Option<&Draft>,
        _: &[ModuleSpec],
        _: bool,
        _: &(dyn for<'a> Fn(&'a str) + Send + Sync),
    ) -> Result<Interpretation, PortError> {
        Ok(self.0.clone())
    }
}

fn registry() -> RwLock<ModuleRegistry> {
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
        rules: String::new(),
        view: ModuleView::Native,
        enabled_by_default: true,
        check: None,
    });
    RwLock::new(registry)
}

fn expense(payload: Value) -> Interpretation {
    Interpretation::Command(Command::new("test", "expense", payload).into())
}

fn ask(
    registry: &RwLock<ModuleRegistry>,
    current: Option<Draft>,
    interpretation: Interpretation,
) -> Result<BarReply, ProposeError> {
    block_on(propose(
        "41000 lunch",
        None,
        None,
        current,
        None,
        &FakeInterpreter(interpretation),
        registry,
        &|_| {},
    ))
}

#[test]
fn valid_phrase_becomes_card() {
    let reply = ask(
        &registry(),
        None,
        expense(json!({ "amount": 41000, "description": "lunch" })),
    );

    let Ok(BarReply::Card { card }) = reply else {
        panic!("expected a card: {reply:?}");
    };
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
fn correction_keeps_the_command_id() {
    let current = Command::new(
        "test",
        "expense",
        json!({ "amount": 1, "description": "x" }),
    );
    let reply = ask(
        &registry(),
        Some(current.clone().into()),
        expense(json!({ "amount": 41000, "description": "lunch" })),
    );
    let Ok(BarReply::Card { card }) = reply else {
        panic!("expected a card: {reply:?}");
    };
    assert_eq!(card.command.id, current.id);
}

#[test]
fn invalid_command_is_rejected() {
    let registry = registry();
    let rejected = ask(
        &registry,
        None,
        expense(json!({ "amount": "a lot", "description": "lunch" })),
    );
    assert!(matches!(
        rejected,
        Err(ProposeError::Invalid(CommandError::InvalidPayload(_)))
    ));

    registry
        .write()
        .unwrap()
        .set_enabled("test", false)
        .unwrap();
    let off = ask(
        &registry,
        None,
        expense(json!({ "amount": 41000, "description": "lunch" })),
    );
    assert!(matches!(
        off,
        Err(ProposeError::Invalid(CommandError::ModuleOff(_)))
    ));
}

#[test]
fn choices_and_answers_reach_the_bar() {
    let registry = registry();
    let choices = ask(
        &registry,
        None,
        Interpretation::Choices(vec!["test".into(), "other".into()]),
    )
    .unwrap();
    assert_eq!(
        serde_json::to_value(choices).unwrap(),
        json!({ "kind": "choices", "modules": ["test", "other"] })
    );

    // A source from a module that wasn't offered has no view to open: it is dropped.
    let source = |module: &str| Source {
        module: module.into(),
        label: "Lunches".into(),
    };
    let answer = Answer {
        text: "41.000".into(),
        sources: vec![source("test"), source("other")],
    };
    let answer = ask(&registry, None, Interpretation::Answer(answer)).unwrap();
    assert_eq!(
        serde_json::to_value(answer).unwrap(),
        json!({ "kind": "answer", "text": "41.000", "sources": [{ "module": "test", "label": "Lunches" }] })
    );
}

#[test]
fn errors_reach_the_ui_as_code_and_detail() {
    let unavailable = ProposeError::from(PortError::Unavailable("offline".into()));
    assert_eq!(
        serde_json::to_value(unavailable).unwrap(),
        json!({ "code": "unavailable", "detail": "offline" })
    );
    let off = ProposeError::from(CommandError::ModuleOff("test".into()));
    assert_eq!(
        serde_json::to_value(off).unwrap(),
        json!({ "code": "module_off", "detail": "test" })
    );
}
