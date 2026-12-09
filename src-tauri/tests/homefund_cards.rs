//! Test plan, flow 1 for HomeFund: an expense with splits and a debt payment through the fake interpreter become
//! valid HomeFund cards, and a debt payment can't pass as an expense (RF-10, RF-11).

use std::sync::RwLock;

use async_trait::async_trait;
use nexus_lib::core::command::Command;
use nexus_lib::core::module::ModuleSpec;
use nexus_lib::core::propose::{BarReply, ProposeError, propose};
use nexus_lib::core::registry::{CommandError, ModuleRegistry};
use nexus_lib::modules::homefund;
use nexus_lib::ports::{Interpretation, Interpreter, PortError};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

struct FakeInterpreter(Command);

#[async_trait]
impl Interpreter for FakeInterpreter {
    async fn interpret(
        &self,
        _: &str,
        _: Option<&Command>,
        modules: &[ModuleSpec],
    ) -> Result<Interpretation, PortError> {
        assert!(modules[0].rules.contains("debt_payment"));
        Ok(Interpretation::Command(self.0.clone()))
    }
}

#[test]
fn homefund_phrases_become_cards() {
    let mut registry = ModuleRegistry::default();
    registry.register(homefund::spec(homefund::DEFAULT_RULES.into()));
    let registry = RwLock::new(registry);
    let ask = |text: &str, action: &str, payload: Value| {
        let command = Command::new(homefund::ID, action, payload);
        block_on(propose(
            text,
            None,
            None,
            &FakeInterpreter(command),
            &registry,
        ))
    };
    let fields = |reply: Result<BarReply, ProposeError>| {
        let Ok(BarReply::Card { card }) = reply else {
            panic!("expected a card: {reply:?}");
        };
        card.fields.into_iter().map(|f| f.name).collect::<Vec<_>>()
    };

    let receipt = ask(
        "Ara, champiñones 8.500 y leche 4.200, con la débito",
        "expense",
        json!({
            "description": "Ara",
            "amountCents": 1_270_000,
            "fromAccountId": "acc-debit",
            "splits": [
                { "description": "Champiñón 250 g", "amountCents": 850_000, "categoryId": "cat-vegetables" },
                { "description": "Leche", "amountCents": 420_000, "categoryId": "cat-dairy" }
            ]
        }),
    );
    assert_eq!(
        fields(receipt),
        ["description", "amountCents", "fromAccountId", "splits"]
    );

    let payment = ask(
        "pagué 500 mil a la AMEX desde Bancolombia",
        "debt_payment",
        json!({ "amountCents": 50_000_000, "fromAccountId": "acc-bank", "toAccountId": "acc-amex" }),
    );
    assert_eq!(
        fields(payment),
        ["amountCents", "fromAccountId", "toAccountId"]
    );

    // RF-11: an expense never names a destination account, and it always has a category.
    for payload in [
        json!({ "description": "AMEX", "amountCents": 1, "fromAccountId": "a", "toAccountId": "b", "categoryId": "c" }),
        json!({ "description": "Ara", "amountCents": 1, "fromAccountId": "a" }),
    ] {
        assert!(matches!(
            ask("x", "expense", payload),
            Err(ProposeError::Invalid(CommandError::InvalidPayload(_)))
        ));
    }
}
