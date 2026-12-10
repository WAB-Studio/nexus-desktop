//! Test plan, flow 3: offline → queue → when back, it is interpreted and waits for Enter.
//! Plus RF-37: notifications held while a meeting records.

mod common;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};

use async_trait::async_trait;
use nexus_lib::core::command::{Command, Draft};
use nexus_lib::core::held_notifier::HeldNotifier;
use nexus_lib::core::module::{ActionSpec, ModuleSpec, ModuleView};
use nexus_lib::core::outbox::Outbox;
use nexus_lib::core::propose::{BarReply, ProposeError};
use nexus_lib::core::queue::{PhraseQueue, QueuedText};
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::ports::{
    Interpretation, Interpreter, ModuleConnector, Notification, Notifier, PortError, Store,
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
        _: Option<&Draft>,
        _: &[ModuleSpec],
    ) -> Result<Interpretation, PortError> {
        if !self.online.load(Ordering::SeqCst) {
            return Err(PortError::Unavailable("offline".into()));
        }
        let payload = json!({ "amount": 41000, "description": "lunch" });
        Ok(Interpretation::Command(
            Command::new("test", "expense", payload).into(),
        ))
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
struct FakeToasts(Mutex<Vec<String>>);

impl Notifier for FakeToasts {
    fn notify(&self, notification: Notification) -> Result<(), PortError> {
        self.0.lock().unwrap().push(notification.title);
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
    let store: Arc<dyn Store> = common::temp_store();
    let claude = FakeInterpreter::default();
    let registry = registry();
    let queue = PhraseQueue::new(store.clone());
    let app = Arc::new(FakeApp::default());
    let outbox = Outbox::new(store.clone());
    outbox.connect(app.clone());

    block_on(async {
        // Offline: the phrase is saved as typed.
        let reply = queue
            .ask("41000 lunch", None, None, None, &claude, &registry)
            .await;
        assert_eq!(reply.unwrap(), BarReply::Queued);
        let texts = |queue: Vec<QueuedText>| queue.into_iter().map(|q| q.text).collect::<Vec<_>>();
        assert_eq!(texts(store.queue().await.unwrap()), ["41000 lunch"]);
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
        assert!(app.0.lock().unwrap().is_empty());
        assert!(store.history().await.unwrap().is_empty());
        // A bar that closes before Enter doesn't lose it: the text waits until its card is saved.
        assert_eq!(queue.next().await.unwrap().unwrap().id, phrase.id);

        outbox.confirm(&card.command).await.unwrap();
        queue.take(phrase.id).await.unwrap();
        assert_eq!(*app.0.lock().unwrap(), [card.command.id]);
        assert!(store.queue().await.unwrap().is_empty());
        assert_eq!(queue.next().await.unwrap(), None);

        // Discard: a queued text the person gave up on never becomes a card.
        claude.online.store(false, Ordering::SeqCst);
        queue
            .ask("typo", None, None, None, &claude, &registry)
            .await
            .unwrap();
        let id = store.queue().await.unwrap()[0].id;
        assert_eq!(queue.take(id).await.unwrap().as_deref(), Some("typo"));
        claude.online.store(true, Ordering::SeqCst);
        assert_eq!(queue.interpret_queued(&claude, &registry).await.unwrap(), 0);
        assert_eq!(queue.next().await.unwrap(), None);
    });
}

#[test]
fn notifications_wait_for_the_recording_to_end() {
    let toasts = Arc::new(FakeToasts::default());
    let held = HeldNotifier::new(toasts.clone());
    held.set_recording(true).unwrap();
    held.notify(Notification {
        title: "inbox".into(),
        body: String::new(),
        actions: Vec::new(),
    })
    .unwrap();
    assert!(toasts.0.lock().unwrap().is_empty());
    held.set_recording(false).unwrap();
    assert_eq!(*toasts.0.lock().unwrap(), ["inbox"]);
}
