//! RF-61: the Inbox reviewed in conversation. Claude gets the deliveries with the saved recipients, proposes the
//! whole batch, takes a correction and shows it again, and only the user's yes writes it: one accept per delivery,
//! none before. Fake Claude, fake HomeFund.

mod common;

use std::collections::{BTreeMap, VecDeque};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use common::{FakeSecrets, temp_store};
use nexus_lib::adapters::mcp::McpServers;
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::core::outbox::Outbox;
use nexus_lib::modules::homefund::review::{Review, Role};
use nexus_lib::modules::homefund::{self, HomeFundConnector};
use nexus_lib::ports::PortError;
use nexus_lib::ports::chat::Chat;
use nexus_lib::testing::fakes::{self, Fakes};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

const MARKET: &str = "00000000-0000-4000-8000-000000000001";
const SALARY: &str = "00000000-0000-4000-8000-000000000002";
const SAVINGS: &str = "00000000-0000-4000-8000-000000000003";
const BANK: &str = "a000000-0000-4000-8000-000000000001";
/// The account the fake HomeFund's saved recipient "Mi Nequi" (3001230346) is.
const NEQUI: &str = "a000000-0000-4000-8000-000000000004";

/// Claude with its replies written in advance; it keeps every prompt it got.
struct FakeClaude {
    replies: Mutex<VecDeque<Value>>,
    prompts: Mutex<Vec<String>>,
}

#[async_trait]
impl Chat for FakeClaude {
    async fn turn(
        &self,
        system: &str,
        prompt: &str,
        _: &Value,
        reads: &[&str],
        piece: &(dyn for<'a> Fn(&'a str) + Send + Sync),
    ) -> Result<Value, PortError> {
        assert_eq!(reads, [homefund::ID], "Claude reads HomeFund");
        // What the user reads never names a tool: Claude is told so.
        assert!(system.contains("never a tool, field or API name"));
        self.prompts.lock().unwrap().push(prompt.to_string());
        let reply = self.replies.lock().unwrap().pop_front().expect("a reply");
        piece(reply["text"].as_str().unwrap());
        Ok(reply)
    }
}

fn item(n: u32, delivery: &str, fields: Value, why: &str) -> Value {
    json!({
        "n": n, "deliveryId": delivery, "decision": "accept", "fields": fields, "recipient": null,
        "show": { "kind": "", "amount": "", "account": "", "category": "", "person": "", "description": "", "when": "", "place": "" },
        "why": why, "doubt": "",
    })
}

fn batch(person: Option<&str>) -> Value {
    let transfer = json!({ "kind": "transfer", "fromAccountId": BANK, "toAccountId": NEQUI });
    let market = person.map_or(json!({}), |p| json!({ "forPerson": p }));
    json!([
        item(1, SAVINGS, transfer, "*0346 es tu Nequi (guardado)"),
        item(2, MARKET, market, "como las anteriores de Test market"),
        item(3, SALARY, json!({}), "tu salario de cada mes"),
    ])
}

/// The writes HomeFund got, every read left out: (tool, its deliveries).
fn writes(fakes: &Fakes) -> Vec<(String, Value)> {
    let received = fakes.received().remove(homefund::ID).unwrap_or_default();
    received
        .into_iter()
        .filter(|call| !call["tool"].as_str().unwrap().starts_with("list_"))
        .map(|call| {
            (
                call["tool"].as_str().unwrap().to_string(),
                call["arguments"]["deliveries"].clone(),
            )
        })
        .collect()
}

#[test]
fn a_batch_is_written_once_after_the_yes() {
    block_on(async {
        let fakes = Arc::new(Fakes::default());
        let (base, _fakes) = fakes::serve(fakes.clone()).await.unwrap();
        fakes.set(&[], true);
        let config = SupabaseConfig {
            url: "http://127.0.0.1:9".into(),
            publishable_key: "sb_publishable_test".into(),
        };
        let auth = Arc::new(SupabaseAuth::new(config, Arc::new(FakeSecrets::default())));
        let apps = BTreeMap::from([(homefund::ID.to_string(), "http://127.0.0.1:9".to_string())]);
        let servers = Arc::new(McpServers::new(apps, auth));
        servers.use_fakes(Some(base));
        let homefund = Arc::new(HomeFundConnector::new(servers));
        let outbox = Outbox::new(temp_store());
        outbox.connect(homefund.clone());

        let claude = FakeClaude {
            replies: Mutex::new(VecDeque::from([
                json!({ "text": "Revisé las 3. ¿La 2 es para alguien? ¿Guardo las 3?", "batch": batch(None), "apply": null }),
                json!({ "text": "Listo, la 2 para Test person. ¿Guardo las 3?", "batch": batch(Some("Test person")), "apply": null }),
                json!({ "text": "Guardando las 3.", "batch": null, "apply": [1, 2, 3] }),
            ])),
            prompts: Mutex::default(),
        };
        let pieces = Mutex::new(String::new());
        let piece = |text: &str| pieces.lock().unwrap().push_str(text);

        let mut review = Review::load(&*homefund, homefund::DEFAULT_RULES)
            .await
            .unwrap();
        review.open(&claude, &piece).await.unwrap();
        // Claude got the deliveries and the saved recipient its proposal names.
        let opening = claude.prompts.lock().unwrap()[0].clone();
        assert!(
            opening.contains(SAVINGS)
                && opening.contains("3001230346")
                && opening.contains("Mi Nequi")
        );
        assert_eq!(review.view().pending, 3);
        assert!(pieces.lock().unwrap().starts_with("Revisé las 3."));

        // A correction shows the batch again; still nothing written.
        review
            .send("la 2 es para Test person", &claude, &outbox, &piece)
            .await
            .unwrap();
        assert!(claude.prompts.lock().unwrap()[1].contains("la 2 es para Test person"));
        assert!(
            writes(&fakes).is_empty(),
            "nothing is written before the yes"
        );

        // The yes: one accept per delivery, as the batch last shown says.
        review
            .send("sí, guárdalas", &claude, &outbox, &piece)
            .await
            .unwrap();
        let written = writes(&fakes);
        assert_eq!(written.len(), 3, "{written:?}");
        assert!(
            written
                .iter()
                .all(|(tool, deliveries)| tool == "accept_deliveries"
                    && deliveries.as_array().unwrap().len() == 1)
        );
        let sent = |id: &str| {
            written
                .iter()
                .map(|(_, d)| &d[0])
                .find(|d| d["id"] == id)
                .cloned()
                .unwrap()
        };
        assert_eq!(sent(SAVINGS)["toAccountId"], NEQUI);
        assert_eq!(sent(MARKET)["forPerson"], "Test person");
        assert!(sent(SALARY).get("forPerson").is_none());

        let view = review.view();
        assert_eq!((view.done, view.total, view.pending), (3, 3, 0));
        let results = view.messages.last().unwrap();
        assert_eq!(results.role, Role::Nexus);
        assert!(results.results.as_ref().unwrap().iter().all(|r| r.saved));

        // Written once: a second yes finds no batch waiting and writes nothing.
        claude
            .replies
            .lock()
            .unwrap()
            .push_back(json!({ "text": "Ya están.", "batch": null, "apply": [1, 2, 3] }));
        review.send("sí", &claude, &outbox, &piece).await.unwrap();
        assert_eq!(writes(&fakes).len(), 3);
    });
}
