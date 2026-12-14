//! RF-49, test plan flow 1 for a receipt's photo: the image pasted into the bar reaches the interpreter with the
//! phrase, and the fake interpreter's reading comes back as one HomeFund expense card with a split per product.

use std::sync::{Mutex, RwLock};

use async_trait::async_trait;
use nexus_lib::core::command::{Command, Draft, Labels};
use nexus_lib::core::module::ModuleSpec;
use nexus_lib::core::propose::{BarReply, propose};
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::modules::homefund;
use nexus_lib::ports::{Image, Interpretation, Interpreter, PortError};
use serde_json::json;
use tauri::async_runtime::block_on;

/// Keeps what it was given and reads the receipt as Claude would.
#[derive(Default)]
struct FakeInterpreter {
    seen: Mutex<Option<(String, Option<Image>)>>,
}

#[async_trait]
impl Interpreter for FakeInterpreter {
    async fn interpret(
        &self,
        text: &str,
        image: Option<&Image>,
        _: Option<&Draft>,
        _: &[ModuleSpec],
        _: bool,
        _: &(dyn for<'a> Fn(&'a str) + Send + Sync),
    ) -> Result<Interpretation, PortError> {
        *self.seen.lock().unwrap() = Some((text.into(), image.cloned()));
        let payload = json!({
            "description": "La Colina",
            "amountCents": 2_870_000,
            "fromAccountId": "acc-visa",
            "occurredAt": "2026-12-06",
            "splits": [
                { "description": "Leche 1 L", "amountCents": 980_000, "categoryId": "cat-dairy" },
                { "description": "Pollo", "amountCents": 1_890_000, "categoryId": "cat-meat" }
            ]
        });
        Ok(Interpretation::Command(Draft {
            command: Command::new(homefund::ID, "expense", payload),
            labels: Labels::from([("/fromAccountId".into(), "Visa".into())]),
            notes: Labels::new(),
        }))
    }
}

#[test]
fn a_receipt_photo_becomes_a_split_expense_card() {
    let mut registry = ModuleRegistry::default();
    registry.register(homefund::spec(homefund::DEFAULT_RULES.into()));
    let registry = RwLock::new(registry);
    let claude = FakeInterpreter::default();
    let image = Image {
        media_type: "image/png".into(),
        data: "iVBORw0KGgo=".into(),
    };

    let reply = block_on(propose(
        "la pagué con la Visa",
        Some(&image),
        None,
        None,
        None,
        &claude,
        &registry,
        &|_| {},
    ));

    let (text, seen) = claude.seen.lock().unwrap().take().unwrap();
    assert!(text.starts_with("la pagué con la Visa"));
    assert_eq!(seen.as_ref(), Some(&image));
    let Ok(BarReply::Card { card }) = reply else {
        panic!("expected a card: {reply:?}");
    };
    assert_eq!(card.command.action, "expense");
    let splits = card.command.payload["splits"].as_array().unwrap();
    assert_eq!(splits.len(), 2);
    let sum: i64 = splits
        .iter()
        .map(|s| s["amountCents"].as_i64().unwrap())
        .sum();
    assert_eq!(sum, card.command.payload["amountCents"].as_i64().unwrap());
    // RNF-11: whatever logs an image shows its type and size, never its bytes.
    assert_eq!(format!("{image:?}"), "Image(image/png, 12 bytes)");
}
