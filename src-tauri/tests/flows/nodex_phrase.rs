//! Test plan, flow 1 for Nodex: a phrase through the fake interpreter becomes a valid Nodex card, and every action
//! reaches a Nodex tool (RF-16, RF-17, RF-18); a secret becomes a `save_secret` card, never a note (RNF-09).

use std::sync::RwLock;

use async_trait::async_trait;
use nexus_lib::core::command::{Command, Draft};
use nexus_lib::core::module::{FieldFormat, ModuleSpec};
use nexus_lib::core::propose::{BarReply, propose};
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::modules::meetings::note;
use nexus_lib::modules::nodex;
use nexus_lib::ports::{Image, Interpretation, Interpreter, PortError};
use serde_json::json;
use tauri::async_runtime::block_on;

struct FakeInterpreter(Command);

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
            None,
            None,
            &FakeInterpreter(command),
            &registry,
            &|_| {},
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

    // RNF-09: a password goes to `save_secret`, value first and masked on the card; only its value may look like one.
    let reply = ask(
        "guarda la clave del wifi: abc123",
        "save_secret",
        json!({ "note": "Wifi", "label": "Contraseña", "value": "clave: abc123" }),
    );
    let Ok(BarReply::Card { card }) = reply else {
        panic!("expected a card: {reply:?}");
    };
    let fields: Vec<_> = card.fields.iter().map(|f| f.name.as_str()).collect();
    assert_eq!(fields, ["value", "label", "note"]);
    assert_eq!(card.formats["value"], FieldFormat::Secret);
    let label = json!({ "note": "Wifi", "label": "clave: abc123", "value": "abc123" });
    assert!(ask("guarda", "save_secret", label).is_err());

    for action in nodex::spec(String::new()).actions {
        assert!(nodex::TOOLS.actions.iter().any(|(a, _)| *a == action.name));
    }
}

/// RNF-09: shelf's RC-26 cases (`apps/nodex/lib/notes/privacy.test.ts`), so both sides refuse the same texts.
#[test]
fn the_detector_agrees_with_nodex() {
    use nodex::privacy::{SecretHit, SecretKind::*, find_secret, luhn_valid};
    let kind = |text: &str| find_secret(text).map(|hit| hit.kind);

    // A label with a value, in either spelling and either separator; with nothing after it, it passes.
    for text in [
        "PIN: 1234",
        "contraseña = hunter2",
        "Contrasena: abc",
        "api key: xyz",
        "- **clave**: abc123",
        "cvv=123",
        // Up to four words before the colon, when one word closes the line.
        "clave del wifi: hunter22",
        "- **Contraseña del router de casa**: casaverde",
        "Mi API key de Stripe = abcd1234",
        "el pin de la tarjeta: 4821",
    ] {
        assert_eq!(kind(text), Some(Label), "{text}");
    }
    for text in [
        "contraseña:",
        "token = ",
        // The words alone, and prose that mentions them with a colon.
        "nunca guardes contraseñas",
        "el PIN del teclado se cambia en VIA",
        "Pinterest: ideas",
        "la clave del éxito: constancia y disciplina",
        "El token se renueva cada hora y se guarda en la caja: revisar",
        "clave del wifi: está en la nota de la casa",
        "pin del mapa: ok",
        "Una clave muy larga que no termina nunca en nada: valor",
        // Digits that fail Luhn, or run past 19.
        "4111111111111112",
        "12345678901234567890",
        "pedido 123456",
        "sk-corto",
        "la cuenta 12345",
        "mi cuenta de ahorros sube",
    ] {
        assert_eq!(kind(text), None, "{text}");
    }
    for text in [
        "4111111111111111",
        "tarjeta 4111 1111 1111 1111 vence",
        "4111-1111-1111-1111",
        "hola 12 4111 1111 1111 1111",
    ] {
        assert_eq!(kind(text), Some(Card), "{text}");
    }
    assert!(luhn_valid("79927398713"));
    assert!(!luhn_valid("79927398710"));
    for text in [
        "sk-abcdefghijklmnopqrstu",
        "ghp_abcdefghijklmnopqrstuvwxyz0123",
        "eyJhbGciOi.eyJzdWIiOiIx.c2lnbmF0dXJl",
        "-----BEGIN PRIVATE KEY-----",
    ] {
        assert_eq!(kind(text), Some(Token), "{text}");
    }
    for text in [
        "cuenta de ahorros 123456789",
        "1234567890 es mi cuenta",
        "Corriente: 123-456-789-0",
    ] {
        assert_eq!(kind(text), Some(Account), "{text}");
    }
    // A meeting's note carries its id: this one was refused as a card, and no new one is.
    let refused = "- meeting_id: e61e863b-d561-4530-8509-94545a669706";
    assert_eq!(kind(refused), Some(Card));
    let new = || format!("- meeting_id: {}", note::new_id());
    assert!((0..3_000).all(|_| kind(&new()).is_none()));

    // The line and the kind, never the value; the first offending line wins.
    assert_eq!(
        find_secret("uno\ndos\nPIN: 987654\ncuatro"),
        Some(SecretHit {
            line: 3,
            kind: Label
        })
    );
    assert_eq!(
        find_secret("a\r\nclave: x\r\n4111111111111111").map(|hit| hit.line),
        Some(2)
    );
    assert_eq!(find_secret("una nota limpia\ncon dos líneas"), None);
}

/// RNF-09: the refusal happens while building the card, which `confirm` runs again, so an edited card can't slip one through.
#[test]
fn nodex_refuses_secrets_before_they_leave() {
    let mut registry = ModuleRegistry::default();
    registry.register(nodex::spec(String::new()));
    let card =
        |action: &str, payload| registry.card(Command::new(nodex::ID, action, payload).into());

    let refused = card(
        "edit",
        json!({ "note": "Banco", "passage": "x", "replacement": "Ahorros 1234567890 en la cuenta" }),
    )
    .unwrap_err();
    let error = serde_json::to_value(&refused).unwrap();
    assert_eq!(error["code"], "nodex.errors.secret");
    assert!(!error["detail"].as_str().unwrap().contains("1234567890"));

    assert!(card("journal", json!({ "text": "tarjeta 4111 1111 1111 1111" })).is_err());
    assert!(
        card(
            "note",
            json!({ "title": "PIN: 4821", "folder": "", "body": "" })
        )
        .is_err()
    );
    assert!(card("journal", json!({ "text": "Pagué la tarjeta." })).is_ok());
}
