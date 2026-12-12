//! RF-62: reminders ring at their time on a fake clock, snooze 10 minutes, and one that came due while Nexus was
//! closed rings once, marked late; a phrase becomes a `create_reminder` card with the right time (fake interpreter);
//! another Claude app sets one through the local MCP, within its daily limit.

use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, SystemTime};

use async_trait::async_trait;
use chrono::{DateTime, FixedOffset};
use nexus_lib::adapters::mcp::local::{self, LocalMcp};
use nexus_lib::core::command::{Command, Draft};
use nexus_lib::core::module::ModuleSpec;
use nexus_lib::core::propose::{BarReply, propose};
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::core::reminders::{CLAUDE_DAILY_LIMIT, Reminders, SNOOZE_ACTION, ms};
use nexus_lib::modules::meetings::mcp::Archive;
use nexus_lib::modules::reminders::connector::ReminderConnector;
use nexus_lib::modules::reminders::mcp::ReminderTools;
use nexus_lib::modules::reminders::{self, CREATE};
use nexus_lib::ports::reminders::Reminder;
use nexus_lib::ports::{
    Clock, Image, Interpretation, Interpreter, ModuleConnector, Notification, Notifier, PortError,
};
use rmcp::model::{CallToolRequestParams, ClientConfig};
use rmcp::service::ServiceExt;
use rmcp::transport::StreamableHttpClientTransport;
use rmcp::transport::streamable_http_client::StreamableHttpClientTransportConfig;
use serde_json::json;
use tauri::async_runtime::{block_on, spawn};
use tokio::net::TcpListener;
use uuid::Uuid;

mod common;
use common::temp_store;

const MINUTE: Duration = Duration::from_secs(60);

struct FakeClock(Mutex<SystemTime>);

impl FakeClock {
    fn advance(&self, by: Duration) {
        *self.0.lock().unwrap() += by;
    }
}

impl Clock for FakeClock {
    fn now(&self) -> SystemTime {
        *self.0.lock().unwrap()
    }
}

#[derive(Default)]
struct FakeNotifier(Mutex<Vec<Notification>>);

impl FakeNotifier {
    fn take(&self) -> Vec<Notification> {
        std::mem::take(&mut self.0.lock().unwrap())
    }
}

impl Notifier for FakeNotifier {
    fn notify(&self, notification: Notification) -> Result<(), PortError> {
        self.0.lock().unwrap().push(notification);
        Ok(())
    }
}

/// The i18n key itself, so the test reads which text was used.
fn key(key: &str) -> String {
    key.to_string()
}

fn fake_clock() -> Arc<FakeClock> {
    Arc::new(FakeClock(Mutex::new(SystemTime::now())))
}

#[test]
fn a_reminder_rings_at_its_time_snoozes_and_rings_late_after_a_restart() {
    let store = temp_store();
    let clock = fake_clock();
    let notifier = FakeNotifier::default();
    let reminders = Reminders::new(store.clone(), clock.clone(), key);
    let id = Uuid::new_v4();
    let at_ms = ms(clock.now() + 20 * MINUTE);
    let reminder = Reminder {
        id,
        text: "sacar la ropa".into(),
        at_ms,
        alarm: false,
        from_claude: false,
    };
    assert!(reminders.add(&reminder).unwrap());
    assert!(
        !reminders.add(&reminder).unwrap(),
        "a retried command saves it once"
    );

    // Not yet: the timer waits for it (at most the longest wait).
    let due = reminders.start(&notifier).unwrap();
    assert_eq!((due.rung, due.next_ms), (0, Some(at_ms)));
    assert!(notifier.take().is_empty());

    // At its time it rings, with Snooze and Done, and is no longer upcoming.
    clock.advance(20 * MINUTE);
    assert_eq!(reminders.ring_due(&notifier).unwrap().rung, 1);
    let rung = notifier.take();
    assert_eq!(rung[0].title, "reminders.notification.title");
    assert_eq!(rung[0].body, "sacar la ropa");
    assert_eq!(rung[0].actions[0].id, format!("{SNOOZE_ACTION}{id}"));
    assert!(reminders.upcoming().unwrap().is_empty());

    // Snooze: 10 minutes later it rings again, not before.
    assert!(reminders.snooze(id).unwrap());
    clock.advance(9 * MINUTE);
    assert_eq!(reminders.ring_due(&notifier).unwrap().rung, 0);
    clock.advance(MINUTE);
    assert_eq!(reminders.ring_due(&notifier).unwrap().rung, 1);
    assert_eq!(notifier.take()[0].body, "sacar la ropa");

    // Nexus closed while one came due: the next start rings it once, marked late, and never again.
    let overdue = Reminder {
        id: Uuid::new_v4(),
        text: "pagar el arriendo".into(),
        at_ms: ms(clock.now() + MINUTE),
        alarm: true,
        from_claude: false,
    };
    reminders.add(&overdue).unwrap();
    clock.advance(3 * 60 * MINUTE);
    let restarted = Reminders::new(store, clock.clone(), key);
    assert_eq!(restarted.start(&notifier).unwrap().rung, 1);
    let late = notifier.take();
    assert_eq!(
        late[0].body,
        "pagar el arriendo reminders.notification.late"
    );
    assert_eq!(late[0].kind, "reminders.alarm");
    assert_eq!(restarted.ring_due(&notifier).unwrap().rung, 0);
    assert!(notifier.take().is_empty());
}

/// Answers as Claude would for «recuérdame en 20 min sacar la ropa» at `now` in Bogotá.
struct FakeInterpreter {
    at: String,
}

#[async_trait]
impl Interpreter for FakeInterpreter {
    async fn interpret(
        &self,
        text: &str,
        _: Option<&Image>,
        _: Option<&Draft>,
        modules: &[ModuleSpec],
        _: bool,
        _: &(dyn for<'a> Fn(&'a str) + Send + Sync),
    ) -> Result<Interpretation, PortError> {
        assert!(text.contains("en 20 min"), "{text}");
        assert!(
            modules[0].rules.contains("RFC 3339"),
            "Claude is told how to write the time"
        );
        let payload = json!({ "text": "sacar la ropa", "at": self.at, "alarm": false });
        Ok(Interpretation::Command(
            Command::new(reminders::ID, CREATE, payload).into(),
        ))
    }
}

#[test]
fn a_phrase_becomes_a_reminder_at_the_right_time() {
    let mut registry = ModuleRegistry::default();
    registry.register(reminders::spec(reminders::DEFAULT_RULES.into()));
    let registry = RwLock::new(registry);
    let bogota = FixedOffset::west_opt(5 * 3600).unwrap();
    let in_20 = DateTime::from_timestamp_millis(ms(SystemTime::now() + 20 * MINUTE))
        .unwrap()
        .with_timezone(&bogota);
    let ask = |at: String| {
        block_on(propose(
            "recuérdame en 20 min sacar la ropa",
            None,
            None,
            None,
            None,
            &FakeInterpreter { at },
            &registry,
            &|_| {},
        ))
    };

    let reply = ask(in_20.to_rfc3339());
    let Ok(BarReply::Card { card }) = reply else {
        panic!("expected a card: {reply:?}");
    };
    let fields: Vec<_> = card.fields.iter().map(|f| f.name.as_str()).collect();
    assert_eq!(fields, ["text", "at", "alarm"]);

    // Enter: saved at that very instant.
    let store = temp_store();
    let saved = Arc::new(Reminders::new(store, fake_clock(), key));
    block_on(ReminderConnector(saved.clone()).execute(&card.command)).unwrap();
    let upcoming = saved.upcoming().unwrap();
    assert_eq!(upcoming[0].at_ms, in_20.timestamp_millis());
    assert_eq!(upcoming[0].id, card.command.id);

    // A time without its offset, or one already gone, never becomes a card.
    assert!(ask(in_20.naive_local().format("%Y-%m-%dT%H:%M:%S").to_string()).is_err());
    assert!(ask((in_20 - chrono::Duration::hours(2)).to_rfc3339()).is_err());
}

#[test]
fn another_claude_app_sets_a_reminder_through_the_local_mcp() {
    let store = temp_store();
    let clock = fake_clock();
    let reminders = Arc::new(Reminders::new(store.clone(), clock.clone(), key));
    let server = LocalMcp {
        reminders: ReminderTools::for_claude_apps(reminders.clone()),
        meetings: Archive::new(store),
        meetings_on: Arc::new(|| false),
    };
    let secret = "k".repeat(64);

    block_on(async {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/mcp", listener.local_addr().unwrap());
        let router = local::router(server, secret.clone());
        spawn(async move { axum::serve(listener, router).await.unwrap() });
        let config =
            StreamableHttpClientTransportConfig::with_uri(url.as_str()).auth_header(secret);
        let client = ClientConfig::default()
            .serve(StreamableHttpClientTransport::from_config(config))
            .await
            .unwrap();

        let create = |minutes: u64| {
            let arguments = json!({ "text": "¿Terminó el release?", "in_minutes": minutes });
            CallToolRequestParams::new("create_reminder")
                .with_arguments(arguments.as_object().unwrap().clone())
        };
        let made = client.call_tool(create(5)).await.unwrap();
        assert_ne!(made.is_error, Some(true), "{:?}", made.content);

        // It rings on the clock like any other, as coming from Claude.
        let notifier = FakeNotifier::default();
        clock.advance(5 * MINUTE);
        assert_eq!(reminders.ring_due(&notifier).unwrap().rung, 1);
        let rung = notifier.take();
        assert_eq!(rung[0].title, "reminders.notification.fromClaude");
        assert_eq!(rung[0].body, "¿Terminó el release?");

        // A loop can't flood the person: the app's daily limit refuses the rest.
        for _ in 1..CLAUDE_DAILY_LIMIT {
            let made = client.call_tool(create(60)).await.unwrap();
            assert_ne!(made.is_error, Some(true), "{:?}", made.content);
        }
        let refused = client.call_tool(create(60)).await.unwrap();
        assert_eq!(refused.is_error, Some(true));
        assert_eq!(reminders.upcoming().unwrap().len(), CLAUDE_DAILY_LIMIT - 1);
    });
}
