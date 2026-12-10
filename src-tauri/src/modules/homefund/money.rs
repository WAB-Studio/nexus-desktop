//! RF-10, RF-11: HomeFund's money model, checked on every card and again on confirm, for what Claude can still get
//! wrong after the schema: the schema already keeps an expense to one account and a transfer to two, but not a card
//! payment written as an expense, a loan received as income, a withdrawal as an expense, a debt owed to the person
//! as a transfer, or a description with the payment method, the time or a receipt number. A refusal names the rule
//! (`homefund.errors.*`); the person says the phrase again or corrects the card.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::Value;
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

use crate::core::command::Command;
use crate::core::registry::CommandError;

/// Patterns are written lowercase and without accents: the text is folded first.
fn pattern(source: &str) -> Regex {
    Regex::new(&format!(r"\b(?:{source})\b")).unwrap()
}

/// Paying a card or a loan (rule 1). «Cuota» alone is not enough: a gym fee is an expense.
static DEBT_PAYMENT: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?:pago|abono)s? (?:de |a |al )?(?:la |el |mi )?(?:tarjeta|tc|visa|mastercard|amex|credito|prestamo|libranza|hipoteca)|cuota (?:del |de la |de )?(?:credito|prestamo|libranza|hipoteca|tarjeta)|(?:credit )?card payment|(?:loan|mortgage) (?:payment|installment)",
    )
});

/// A loan the person received (rule 2).
static DISBURSEMENT: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"desembolso|disbursement|prestamo|libranza|loan"));

/// Money between the person's own accounts (rule 3).
static OWN_TRANSFER: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"cajero|atm|(?:cash )?withdrawal|retiro (?:en |de |del )?(?:cajero|efectivo)|traslado|a (?:mis? |la )?(?:cuenta de )?ahorros?|to (?:my )?savings",
    )
});

/// Money someone else owes the person (rule 4).
static OWED: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"me debe|owes me|prestamo a|le preste|les preste|lent|loan to"));

/// The payment method (rule 6): it is already the movement's account.
static PAYMENT_METHOD: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?:con|en|por|by|with|in|via|paid with|pagado con) (?:la |el |mi |the |my )?(?:tarjeta|tc|debito|credito|efectivo|nequi|daviplata|pse|visa|mastercard|amex|card|cash|transferencia|bank transfer)",
    )
});

/// A time or a receipt number (rule 6).
static TIME_OR_RECEIPT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"\b(?:[01]?\d|2[0-3]):[0-5]\d\b|\b\d{1,2} ?(?:(?:am|pm)\b|a\. ?m\.|p\. ?m\.)|\ba las \d{1,2}\b|(?:\b(?:comprobante|recibo|factura|ticket|ref|referencia|receipt|invoice|aprobacion|transaccion|no|nro)\b|#|n[°º])[ .:#°º]*\d{3,}",
    )
    .unwrap()
});

/// Accents folded away and lowercase, so «Préstamo» and «prestamo» are one word.
fn fold(text: &str) -> String {
    text.nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect::<String>()
        .to_lowercase()
}

fn refuse(code: &'static str, hit: &str) -> Result<(), CommandError> {
    Err(CommandError::Refused {
        code,
        detail: hit.to_string(),
    })
}

fn found(regex: &Regex, text: &str) -> Option<String> {
    regex.find(text).map(|m| m.as_str().to_string())
}

pub fn check(command: &Command) -> Result<(), CommandError> {
    let payload = &command.payload;
    let Some(description) = payload.get("description").and_then(Value::as_str) else {
        return Ok(());
    };
    let text = fold(description);
    // An Inbox correction says its kind only when it changes it.
    let kind = match command.action.as_str() {
        "accept_delivery" => payload.get("kind").and_then(Value::as_str).unwrap_or(""),
        action => action,
    };
    let has = |field: &str| payload.get(field).is_some_and(|v| !v.is_null());

    if matches!(kind, "expense" | "transfer")
        && let Some(hit) = found(&DEBT_PAYMENT, &text)
    {
        return refuse("homefund.errors.debtPayment", &hit);
    }
    if kind == "income"
        && !has("fromPerson")
        && let Some(hit) = found(&DISBURSEMENT, &text)
    {
        return refuse("homefund.errors.disbursement", &hit);
    }
    if matches!(kind, "expense" | "income")
        && let Some(hit) = found(&OWN_TRANSFER, &text)
    {
        return refuse("homefund.errors.ownTransfer", &hit);
    }
    // A new loan to someone is an expense for them; a transfer would need an account for the debt.
    let owed_ok =
        (kind == "expense" && has("forPerson")) || (kind == "income" && has("fromPerson"));
    if !owed_ok && let Some(hit) = found(&OWED, &text) {
        return refuse("homefund.errors.owed", &hit);
    }
    // «Retiro en efectivo» is a transfer's what, not its payment method.
    if matches!(kind, "expense" | "income")
        && let Some(hit) = found(&PAYMENT_METHOD, &text)
    {
        return refuse("homefund.errors.description", &hit);
    }
    if let Some(hit) = found(&TIME_OR_RECEIPT, &text) {
        return refuse("homefund.errors.description", &hit);
    }
    Ok(())
}
