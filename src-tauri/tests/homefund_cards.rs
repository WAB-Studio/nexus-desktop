//! Test plan, flow 1 for HomeFund: an expense with splits and a debt payment through the fake interpreter become
//! valid HomeFund cards, and a debt payment can't pass as an expense (RF-10, RF-11). The card shows names and
//! amounts instead of raw ids and cents, and an id field lists what it can be changed to (RF-03). The core, not the
//! card, says what keeps an edited card from being saved (RF-10, R4-14).

use std::sync::RwLock;

use async_trait::async_trait;
use nexus_lib::core::card_check::{
    AmountProblem, CardState, CurrencyMismatch, SplitsGap, confirm_refusal,
};
use nexus_lib::core::command::{Command, Draft, Labels};
use nexus_lib::core::module::{FieldFormat, ModuleSpec};
use nexus_lib::core::options::{FieldOption, field_options};
use nexus_lib::core::propose::{BarReply, ProposeError, propose};
use nexus_lib::core::registry::{CommandError, ModuleRegistry};
use nexus_lib::modules::homefund;
use nexus_lib::ports::{Image, Interpretation, Interpreter, ModuleConnector, PortError};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

struct FakeInterpreter(Draft);

#[async_trait]
impl Interpreter for FakeInterpreter {
    async fn interpret(
        &self,
        _: &str,
        _: Option<&Image>,
        _: Option<&Draft>,
        modules: &[ModuleSpec],
        _: bool,
        _: &(dyn for<'a> Fn(&'a str) + Send + Sync),
    ) -> Result<Interpretation, PortError> {
        assert!(modules[0].rules.contains("debt_payment"));
        Ok(Interpretation::Command(self.0.clone()))
    }
}

/// HomeFund's read-only tools, answering with rows shaped like the real `list_accounts`.
struct FakeHomeFund;

#[async_trait]
impl ModuleConnector for FakeHomeFund {
    fn module(&self) -> &'static str {
        homefund::ID
    }

    async fn execute(&self, _: &Command) -> Result<Value, PortError> {
        unreachable!("options never write")
    }

    async fn query(&self, tool: &str, _: Value) -> Result<Value, PortError> {
        assert_eq!(tool, "list_accounts");
        Ok(json!([
            { "id": "acc-bank", "name": "Bancolombia", "kind": "bank", "currency": "COP" },
            { "id": "acc-amex", "name": "AMEX", "kind": "card" },
            { "id": "acc-broken" }
        ]))
    }
}

fn registry() -> RwLock<ModuleRegistry> {
    let mut registry = ModuleRegistry::default();
    registry.register(homefund::spec(homefund::DEFAULT_RULES.into()));
    RwLock::new(registry)
}

#[test]
fn homefund_phrases_become_cards() {
    let registry = registry();
    let ask = |text: &str, action: &str, payload: Value, labels: Labels| {
        let command = Command::new(homefund::ID, action, payload);
        block_on(propose(
            text,
            None,
            None,
            None,
            None,
            &FakeInterpreter(Draft {
                command,
                labels,
                notes: Labels::new(),
            }),
            &registry,
            &|_| {},
        ))
    };
    let card = |reply: Result<BarReply, ProposeError>| {
        let Ok(BarReply::Card { card }) = reply else {
            panic!("expected a card: {reply:?}");
        };
        card
    };
    let names = |card: &nexus_lib::core::command::Card| {
        card.fields
            .iter()
            .map(|f| f.name.clone())
            .collect::<Vec<_>>()
    };

    let receipt = card(ask(
        "Ara, champiñones 8.500 y leche 4.200, con la débito",
        "expense",
        json!({
            "description": "Ara",
            "amountCents": 1_270_000,
            "fromAccountId": "acc-debit",
            "occurredAt": "2026-12-09",
            "splits": [
                { "description": "Champiñón 250 g", "amountCents": 850_000, "categoryId": "cat-vegetables" },
                { "description": "Leche", "amountCents": 420_000, "categoryId": "cat-dairy" }
            ]
        }),
        Labels::from([
            ("/fromAccountId".into(), "Débito Bancolombia".into()),
            ("/amountCents".into(), "COP".into()),
            ("/splits/1/categoryId".into(), "Lácteos".into()),
            // Not in the payload: dropped, so a stale label never shows.
            ("/toAccountId".into(), "AMEX".into()),
        ]),
    ));
    assert_eq!(
        names(&receipt),
        [
            "description",
            "amountCents",
            "fromAccountId",
            "splits",
            "occurredAt"
        ]
    );
    assert_eq!(
        receipt.labels.keys().collect::<Vec<_>>(),
        ["/amountCents", "/fromAccountId", "/splits/1/categoryId"]
    );
    // The labels are only for the card: the payload sent to HomeFund still has the ids.
    assert_eq!(receipt.command.payload["fromAccountId"], "acc-debit");
    assert_eq!(receipt.formats["amountCents"], FieldFormat::Money);
    assert!(matches!(
        &receipt.formats["categoryId"],
        FieldFormat::Options { tool, .. } if tool == "list_categories"
    ));

    let payment = card(ask(
        "pagué 500 mil a la AMEX desde Bancolombia",
        "debt_payment",
        json!({ "amountCents": 50_000_000, "fromAccountId": "acc-bank", "toAccountId": "acc-amex", "occurredOn": "2026-12-09" }),
        Labels::new(),
    ));
    assert_eq!(
        names(&payment),
        ["amountCents", "fromAccountId", "toAccountId", "occurredOn"]
    );

    // RF-11: an expense never names a destination account, and it always has a category.
    for payload in [
        json!({ "description": "AMEX", "amountCents": 1, "fromAccountId": "a", "toAccountId": "b", "categoryId": "c" }),
        json!({ "description": "Ara", "amountCents": 1, "fromAccountId": "a" }),
    ] {
        assert!(matches!(
            ask("x", "expense", payload, Labels::new()),
            Err(ProposeError::Invalid(CommandError::InvalidPayload(_)))
        ));
    }
}

#[test]
fn id_fields_offer_the_apps_own_list() {
    let registry = registry();
    let options = block_on(field_options(
        &registry,
        &FakeHomeFund,
        "debt_payment",
        "fromAccountId",
    ))
    .unwrap();
    // A row without the label can't be shown, so it isn't offered.
    assert_eq!(
        options,
        [
            FieldOption {
                id: "acc-bank".into(),
                label: "Bancolombia".into(),
                currency: Some("COP".into())
            },
            FieldOption {
                id: "acc-amex".into(),
                label: "AMEX".into(),
                currency: None
            },
        ]
    );
    // An amount has no list.
    assert!(
        block_on(field_options(
            &registry,
            &FakeHomeFund,
            "expense",
            "amountCents"
        ))
        .is_err()
    );

    // Every list is read with a tool HomeFund's connector lets through as read-only.
    let registry = registry.read().unwrap();
    for action in homefund::spec(String::new()).actions {
        for field in action.schema["properties"].as_object().unwrap().keys() {
            if let Ok(Some(FieldFormat::Options { tool, .. })) =
                registry.format(homefund::ID, action.name, field)
            {
                assert!(homefund::TOOLS.queries.contains(&tool.as_str()), "{tool}");
            }
        }
    }
}

#[test]
fn the_core_says_what_keeps_an_edited_card_from_saving() {
    let registry = registry();
    let registry = registry.read().unwrap();
    let check = |payload: Value, labels: Labels, currencies: Labels| {
        let card = CardState {
            command: Command::new(homefund::ID, "expense", payload),
            labels,
            missing: vec!["amountCents".into()],
            currencies,
        };
        registry.problems(&card).unwrap()
    };
    let receipt = |total: Value, line: i64| {
        json!({
            "description": "Ara",
            "amountCents": total,
            "fromAccountId": "acc-bank",
            "splits": [
                { "amountCents": 850_000, "categoryId": "cat-vegetables" },
                { "amountCents": line, "categoryId": "cat-dairy" }
            ]
        })
    };
    let peso = Labels::from([("/fromAccountId".into(), "COP".into())]);

    let fine = check(
        receipt(json!(1_270_000), 420_000),
        Labels::new(),
        peso.clone(),
    );
    assert!(fine.can_save, "{fine:?}");

    // RF-10: the products don't add up to the total.
    let gap = check(
        receipt(json!(1_000_000), 420_000),
        Labels::new(),
        peso.clone(),
    );
    assert!(!gap.can_save);
    assert_eq!(
        gap.splits_gap,
        Some(SplitsGap {
            sum: 1_270_000,
            total: Some(1_000_000)
        })
    );

    // A required amount still empty, and a line past the schema's cap.
    let wrong = check(
        receipt(Value::Null, 2_000_000_000_000),
        Labels::new(),
        peso.clone(),
    );
    assert!(!wrong.can_save);
    assert_eq!(wrong.missing, ["amountCents"]);
    assert_eq!(
        wrong.amounts.get("/splits/1/amountCents"),
        Some(&AmountProblem::AmountTooLarge {
            max: 1_000_000_000_000
        })
    );

    // R4-14: a euro amount on a peso account.
    let euros = Labels::from([("/amountCents".into(), "EUR".into())]);
    let mismatch = check(
        receipt(json!(1_270_000), 420_000),
        euros.clone(),
        peso.clone(),
    );
    assert!(!mismatch.can_save);
    assert_eq!(
        mismatch.currency,
        Some(CurrencyMismatch {
            amount: "EUR".into(),
            account: "COP".into(),
            sent: "COP".into()
        })
    );

    // `confirm` refuses both again, for a command that skipped the card's Save.
    let state = |total: i64, labels: Labels| CardState {
        command: Command::new(homefund::ID, "expense", receipt(json!(total), 420_000)),
        labels,
        missing: Vec::new(),
        currencies: peso.clone(),
    };
    assert!(confirm_refusal(&state(1_270_000, Labels::new())).is_none());
    assert!(confirm_refusal(&state(1_000_000, Labels::new())).is_some());
    assert!(confirm_refusal(&state(1_270_000, euros)).is_some());
}
