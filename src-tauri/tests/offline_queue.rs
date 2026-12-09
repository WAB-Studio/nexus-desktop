//! Test plan, flow 3: offline → queue → when back, it is interpreted and waits for Enter.
//! Plus RF-37: notifications held while a meeting records.

use std::collections::HashMap;
use std::fs;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};

use async_trait::async_trait;
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::core::command::Command;
use nexus_lib::core::held_notifier::HeldNotifier;
use nexus_lib::core::module::{ActionSpec, ModuleSpec, ModuleView};
use nexus_lib::core::outbox::Outbox;
use nexus_lib::core::propose::{BarReply, ProposeError};
use nexus_lib::core::queue::PhraseQueue;
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::ports::{
    Interpretation, Interpreter, ModuleConnector, Notifier, PortError, SecretStore, Store,
};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use uuid::Uuid;

/// Fake Claude: unreachable until `online`.
#[derive(Default)]
struct FakeInterpreter {
    online: AtomicBool,
}

#[async_trait]
impl Interpreter for FakeInterpreter {
    async fn interpret(
        &self,
        _: &str,
        _: Option<&Command>,
        _: &[ModuleSpec],
    ) -> Result<Interpretation, PortError> {
        if !self.online.load(Ordering::SeqCst) {
            return Err(PortError::Unavailable("offline".into()));
        }
        let payload = json!({ "amount": 41000, "description": "lunch" });
        Ok(Interpretation::Command(Command::new(
            "test", "expense", payload,
        )))
    }
}

#[derive(Default)]
struct FakeApp(Mutex<Vec<Uuid>>);

#[async_trait]
impl ModuleConnector for FakeApp {
    fn module(&self) -> &'static str {
        "test"
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        self.0.lock().unwrap().push(command.id);
        Ok(Value::Null)
    }
}

#[derive(Default)]
struct FakeSecrets(Mutex<HashMap<String, String>>);

impl SecretStore for FakeSecrets {
    fn get(&self, key: &str) -> Result<Option<String>, PortError> {
        Ok(self.0.lock().unwrap().get(key).cloned())
    }
    fn set(&self, key: &str, value: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().insert(key.into(), value.into());
        Ok(())
    }
    fn delete(&self, key: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().remove(key);
        Ok(())
    }
}

#[derive(Default)]
struct FakeToasts(Mutex<Vec<String>>);

impl Notifier for FakeToasts {
    fn notify(&self, title: &str, _: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().push(title.into());
        Ok(())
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
                    "amount": { "type": "integer" }
                },
                "required": ["description", "amount"]
            }),
        }],
        rules: String::new(),
        view: ModuleView::Native,
        enabled_by_default: true,
        check: None,
    });
    RwLock::new(registry)
}

#[test]
fn offline_phrase_is_queued_then_waits_for_enter() {
    let dir = std::env::temp_dir().join(format!("nexus-test-{}", Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    let store: Arc<dyn Store> =
        Arc::new(SqlCipherStore::open(&dir.join("nexus.db"), &FakeSecrets::default()).unwrap());
    let claude = FakeInterpreter::default();
    let registry = registry();
    let queue = PhraseQueue::new(store.clone());
    let app = Arc::new(FakeApp::default());
    let outbox = Outbox::new(store.clone());
    outbox.connect(app.clone());

    block_on(async {
        // Offline: the phrase is saved as typed.
        let reply = queue
            .ask("41000 lunch", None, None, &claude, &registry)
            .await;
        assert_eq!(reply.unwrap(), BarReply::Queued);
        assert_eq!(store.queue().await.unwrap(), ["41000 lunch"]);
        let still_away = queue.interpret_queued(&claude, &registry).await;
        assert!(matches!(still_away, Err(ProposeError::Unavailable(_))));
        assert_eq!(queue.next().await.unwrap(), None);

        // Back: the card is ready, but nothing reaches the app before Enter.
        claude.online.store(true, Ordering::SeqCst);
        assert_eq!(queue.interpret_queued(&claude, &registry).await.unwrap(), 1);
        let phrase = queue.next().await.unwrap().unwrap();
        assert_eq!(phrase.text, "41000 lunch");
        let Some(BarReply::Card { card }) = phrase.reply else {
            panic!("expected a card, got {:?}", phrase.reply);
        };
        assert!(store.queue().await.unwrap().is_empty());
        assert!(app.0.lock().unwrap().is_empty());
        assert!(store.history().await.unwrap().is_empty());

        outbox.confirm(&card.command).await.unwrap();
        assert_eq!(*app.0.lock().unwrap(), [card.command.id]);
    });

    drop((outbox, queue, store));
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn notifications_wait_for_the_recording_to_end() {
    let toasts = Arc::new(FakeToasts::default());
    let held = HeldNotifier::new(toasts.clone());
    held.set_recording(true).unwrap();
    held.notify("inbox", "").unwrap();
    assert!(toasts.0.lock().unwrap().is_empty());
    held.set_recording(false).unwrap();
    assert_eq!(*toasts.0.lock().unwrap(), ["inbox"]);
}
