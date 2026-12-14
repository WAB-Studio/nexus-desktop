//! Test plan, flow 1 for HomeFund's money model (RF-10, RF-11): the fake interpreter proposes what Claude could get
//! wrong, one case per rule, and the card's validation refuses it; the right way to say it still becomes a card.

use std::sync::RwLock;

use async_trait::async_trait;
use nexus_lib::core::command::{Command, Draft};
use nexus_lib::core::module::ModuleSpec;
use nexus_lib::core::propose::{BarReply, ProposeError, propose};
use nexus_lib::core::registry::{CommandError, ModuleRegistry};
use nexus_lib::modules::homefund;
use nexus_lib::ports::{Image, Interpretation, Interpreter, PortError};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

struct FakeInterpreter(Command);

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
        Ok(Interpretation::Command(self.0.clone().into()))
    }
}

fn ask(action: &str, payload: Value) -> Result<BarReply, ProposeError> {
    let mut registry = ModuleRegistry::default();
    registry.register(homefund::spec(homefund::DEFAULT_RULES.into()));
    let command = Command::new(homefund::ID, action, payload);
    block_on(propose(
        "x",
        None,
        None,
        None,
        None,
        &FakeInterpreter(command),
        &RwLock::new(registry),
        &|_| {},
    ))
}

fn expense(description: &str) -> Value {
    json!({ "description": description, "amountCents": 100, "fromAccountId": "acc-bank", "categoryId": "cat-food", "occurredAt": "2026-12-09" })
}

fn income(description: &str) -> Value {
    json!({ "description": description, "amountCents": 100, "toAccountId": "acc-bank", "categoryId": "cat-food", "occurredAt": "2026-12-09" })
}

fn transfer(description: &str) -> Value {
    json!({ "description": description, "amountCents": 100, "fromAccountId": "acc-bank", "toAccountId": "acc-cash", "occurredAt": "2026-12-09" })
}

fn with(mut payload: Value, field: &str, value: Value) -> Value {
    payload[field] = value;
    payload
}

#[track_caller]
fn refused(reply: Result<BarReply, ProposeError>, expected: &str) {
    match reply {
        Err(ProposeError::Invalid(CommandError::Refused { code, .. })) if code == expected => {}
        other => panic!("expected {expected}: {other:?}"),
    }
}

#[track_caller]
fn card(reply: Result<BarReply, ProposeError>) {
    assert!(matches!(reply, Ok(BarReply::Card { .. })), "{reply:?}");
}

#[test]
fn a_card_or_loan_payment_is_never_an_expense() {
    refused(
        ask("expense", expense("Pago tarjeta AMEX")),
        "homefund.errors.debtPayment",
    );
    refused(
        ask("expense", expense("Cuota del crédito de la moto")),
        "homefund.errors.debtPayment",
    );
    refused(
        ask("transfer", transfer("Abono a la Visa")),
        "homefund.errors.debtPayment",
    );
    card(ask(
        "debt_payment",
        json!({ "amountCents": 100, "fromAccountId": "acc-bank", "toAccountId": "acc-card", "occurredOn": "2026-12-09" }),
    ));
    // A fee is not a loan.
    card(ask("expense", expense("Gimnasio — cuota de diciembre")));
}

#[test]
fn a_loan_disbursement_is_never_income() {
    refused(
        ask("income", income("Desembolso crédito moto")),
        "homefund.errors.disbursement",
    );
    refused(
        ask("income", income("Préstamo de libranza")),
        "homefund.errors.disbursement",
    );
    card(ask("transfer", transfer("Desembolso crédito moto")));
}

#[test]
fn money_between_own_accounts_is_a_transfer() {
    refused(
        ask("expense", expense("Retiro cajero Bancolombia")),
        "homefund.errors.ownTransfer",
    );
    refused(
        ask("income", income("Traslado desde Nequi")),
        "homefund.errors.ownTransfer",
    );
    // An expense with a destination is refused by the schema itself.
    assert!(matches!(
        ask(
            "expense",
            with(expense("Bancolombia"), "toAccountId", json!("acc-cash"))
        ),
        Err(ProposeError::Invalid(CommandError::InvalidPayload(_)))
    ));
    card(ask("transfer", transfer("Retiro en efectivo")));
}

#[test]
fn what_someone_owes_is_never_an_account() {
    refused(
        ask("transfer", transfer("Préstamo a Lucía")),
        "homefund.errors.owed",
    );
    refused(
        ask("income", income("Me debe Juan")),
        "homefund.errors.owed",
    );
    refused(
        ask("expense", expense("Le presté a Lucía")),
        "homefund.errors.owed",
    );
    card(ask(
        "expense",
        with(expense("Préstamo"), "forPerson", json!("Lucía")),
    ));
    card(ask(
        "income",
        with(
            income("Me pagó lo que le presté"),
            "fromPerson",
            json!("Lucía"),
        ),
    ));
    // An old debt that left no account.
    card(ask(
        "already_owed",
        json!({ "name": "Ana", "amountCents": 38_576_600, "currency": "COP", "since": "2026-03-01" }),
    ));
}

#[test]
fn an_invoice_with_several_products_is_one_movement_with_splits() {
    let receipt = with(
        expense("Ara"),
        "splits",
        json!([
            { "description": "Champiñón 250 g", "amountCents": 60, "categoryId": "cat-vegetables" },
            { "description": "Leche", "amountCents": 40, "categoryId": "cat-dairy" }
        ]),
    );
    card(ask("expense", receipt.clone()));
    // A movement per product (a split with its own account) is not a split.
    let mut apart = receipt;
    apart["splits"][1]["fromAccountId"] = json!("acc-bank");
    assert!(matches!(
        ask("expense", apart),
        Err(ProposeError::Invalid(CommandError::InvalidPayload(_)))
    ));
}

#[test]
fn the_description_says_only_what_and_where() {
    for description in [
        "Ara — Leche con la débito",
        "Éxito, pagado con tarjeta",
        "Almuerzo 12:45",
        "Droguería a las 3",
        "Factura #123456",
        "Rappi — comprobante 98765",
    ] {
        refused(
            ask("expense", expense(description)),
            "homefund.errors.description",
        );
    }
    refused(
        ask("transfer", transfer("Bancolombia ref 556677")),
        "homefund.errors.description",
    );
    card(ask("expense", expense("Ara — Champiñón 250 g")));
}

#[test]
fn a_bank_statement_is_never_imported_from_nexus() {
    assert!(matches!(
        ask(
            "import_statement",
            json!({ "accountId": "acc-bank", "rows": [] })
        ),
        Err(ProposeError::Invalid(CommandError::UnknownAction(_)))
    ));
}
