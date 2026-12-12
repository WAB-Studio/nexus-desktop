//! Test plan, flow 3 (RF-38, RF-39): offline → a clear `unavailable`, nothing stored; an app that doesn't answer →
//! the error comes back for the card's Retry, which sends the same command once.
//! Plus RF-37: notifications held while a meeting records.

mod common;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};

use async_trait::async_trait;
use nexus_lib::core::command::{Command, Draft};
use nexus_lib::core::held_notifier::HeldNotifier;
use nexus_lib::core::module::{ActionSpec, ModuleSpec, ModuleView};
use nexus_lib::core::outbox::{CommandStatus, Outbox};
use nexus_lib::core::propose::{BarReply, ProposeError, propose};
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::ports::{
    Image, Interpretation, Interpreter, ModuleConnector, Notification, Notifier, PortError, Store,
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
        _: Option<&Image>,
        _: Option<&Draft>,
        _: &[ModuleSpec],
        _: bool,
        _: &(dyn for<'a> Fn(&'a str) + Send + Sync),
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

/// Fake app: doesn't answer until `up`; keeps the ids it applied.
#[derive(Default)]
struct FakeApp {
    up: AtomicBool,
    applied: Mutex<Vec<Uuid>>,
}

#[async_trait]
impl ModuleConnector for FakeApp {
    fn module(&self) -> &'static str {
        "test"
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        if !self.up.load(Ordering::SeqCst) {
            return Err(PortError::Unavailable("down".into()));
        }
        self.applied.lock().unwrap().push(command.id);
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
fn offline_stores_nothing_and_an_app_down_waits_for_retry() {
    let store: Arc<dyn Store> = common::temp_store();
    let claude = FakeInterpreter::default();
    let registry = registry();
    let app = Arc::new(FakeApp::default());
    let outbox = Outbox::new(store.clone());
    outbox.connect(app.clone());

    block_on(async {
        // Offline: a clear `unavailable` for the bar, which keeps the phrase; nothing is stored.
        let reply = propose(
            "41000 lunch",
            None,
            None,
            None,
            None,
            &claude,
            &registry,
            &|_| {},
        )
        .await;
        assert!(matches!(reply, Err(ProposeError::Unavailable(_))));
        assert!(store.history().await.unwrap().is_empty());

        // Back: the same phrase, typed again, makes the card.
        claude.online.store(true, Ordering::SeqCst);
        let reply = propose(
            "41000 lunch",
            None,
            None,
            None,
            None,
            &claude,
            &registry,
            &|_| {},
        )
        .await;
        let Ok(BarReply::Card { card }) = reply else {
            panic!("expected a card, got {reply:?}");
        };

        // The app is down: Enter gets the error back and the history says failed; nothing retries it.
        let first = outbox.confirm(&card.command).await;
        assert!(matches!(first, Err(PortError::Unavailable(_))));
        assert!(app.applied.lock().unwrap().is_empty());
        let history = store.history().await.unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].status, CommandStatus::Failed);

        // Retry on the card sends the same command id once; a second press applies nothing more.
        app.up.store(true, Ordering::SeqCst);
        outbox.confirm(&card.command).await.unwrap();
        outbox.confirm(&card.command).await.unwrap();
        assert_eq!(*app.applied.lock().unwrap(), [card.command.id]);
        let history = store.history().await.unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].status, CommandStatus::Sent);
    });
}

#[test]
fn notifications_wait_for_the_recording_to_end() {
    let toasts = Arc::new(FakeToasts::default());
    let held = HeldNotifier::new(toasts.clone());
    held.set_recording(true).unwrap();
    held.notify(Notification {
        kind: "homefund.inbox".into(),
        title: "inbox".into(),
        body: String::new(),
        actions: Vec::new(),
    })
    .unwrap();
    assert!(toasts.0.lock().unwrap().is_empty());
    held.set_recording(false).unwrap();
    assert_eq!(*toasts.0.lock().unwrap(), ["inbox"]);
}
