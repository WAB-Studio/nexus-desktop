//! RNF-07: the test MCP turns on with every app on its fake, answers `set_scenario` and `read_state` only with the
//! key of this activation, and when it turns off the apps point back to the real servers.

use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

use nexus_lib::adapters::mcp::McpServers;
use nexus_lib::adapters::session::Session;
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::adapters::windows::audio_capture::WasapiCapture;
use nexus_lib::core::command::Command;
use nexus_lib::core::held_notifier::HeldNotifier;
use nexus_lib::modules::meetings::service::Meetings;
use nexus_lib::ports::{Notification, Notifier, PortError, SecretStore, Store};
use nexus_lib::{adapters, modules, testing};
use rmcp::RoleClient;
use rmcp::model::{CallToolRequestParams, ClientConfig};
use rmcp::service::{RunningService, ServiceExt};
use rmcp::transport::StreamableHttpClientTransport;
use rmcp::transport::streamable_http_client::StreamableHttpClientTransportConfig;
use serde_json::{Value, json};
use tauri::Manager;
use tauri::async_runtime::block_on;
use tauri::test::{mock_builder, mock_context, noop_assets};
use uuid::Uuid;

mod common;
use common::{FakeSecrets, temp_store};

struct SilentNotifier;

impl Notifier for SilentNotifier {
    fn notify(&self, _: Notification) -> Result<(), PortError> {
        Ok(())
    }
}

fn notify(app: &tauri::App<tauri::test::MockRuntime>, title: &str) {
    let notification = Notification {
        kind: "homefund.inbox".into(),
        title: title.into(),
        body: String::new(),
        actions: Vec::new(),
    };
    app.state::<Arc<dyn Notifier>>()
        .notify(notification)
        .unwrap();
}

const REAL_HOMEFUND: &str = "https://homefundapp.vercel.app";

async fn connect(url: &str, key: &str) -> Option<RunningService<RoleClient, ClientConfig>> {
    let config = StreamableHttpClientTransportConfig::with_uri(url).auth_header(key);
    let transport = StreamableHttpClientTransport::from_config(config);
    ClientConfig::default().serve(transport).await.ok()
}

async fn call(
    client: &RunningService<RoleClient, ClientConfig>,
    tool: &str,
    args: Value,
) -> String {
    let Value::Object(args) = args else { panic!() };
    let params = CallToolRequestParams::new(tool.to_string()).with_arguments(args);
    let result = client.call_tool(params).await.unwrap();
    assert_ne!(result.is_error, Some(true), "{tool}: {:?}", result.content);
    result.content[0].as_text().unwrap().text.clone()
}

#[test]
fn test_mcp_answers_only_with_its_key() {
    let dir = std::env::temp_dir().join(format!("nexus-test-mcp-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let secrets: Arc<dyn SecretStore> = Arc::new(FakeSecrets::default());
    app.manage(RwLock::new(modules::registry(&dir)));
    let db = temp_store();
    app.manage(db.clone());
    let store: Arc<dyn Store> = db.clone();
    app.manage(store.clone());
    testing::setup(&app).unwrap();
    modules::meetings::runtime::manage_notifier(&app, Arc::new(SilentNotifier), || false);
    let config = SupabaseConfig {
        url: "http://127.0.0.1:9".into(),
        publishable_key: "sb_publishable_test".into(),
    };
    let supabase = Arc::new(SupabaseAuth::new(config, secrets));
    let apps = [
        ("homefund", REAL_HOMEFUND),
        ("nodex", "https://nodexshelf.vercel.app"),
    ];
    let apps = apps.map(|(m, u)| (m.to_string(), u.to_string())).into();
    let mcp = Arc::new(McpServers::new(apps, supabase.clone()));
    app.manage(Session {
        supabase,
        mcp: mcp.clone(),
    });
    adapters::claude::setup(&app, None).unwrap();
    app.manage(Mutex::new(Meetings::new(
        dir.join("meetings"),
        Arc::new(WasapiCapture),
        db.clone(),
    )));

    // A panic inside the MCP server leaves the client waiting forever: fail fast instead.
    let run = async {
        // Outside a test run nothing is recorded.
        notify(&app, "before");
        // The person's own History, from before the run: read_state never shows it.
        let own = Command::new("homefund", "expense", json!({}));
        store.push_outbox(&own).await.unwrap();
        tokio::time::sleep(Duration::from_millis(5)).await;
        let started = testing::start(app.handle()).await.unwrap();
        assert!(started.url.starts_with("http://127.0.0.1:"));

        // Without the key, or with another one, there is no MCP.
        assert!(connect(&started.url, "").await.is_none());
        assert!(connect(&started.url, "wrong").await.is_none());

        let client = connect(&started.url, &started.key).await.unwrap();
        call(&client, "set_scenario", json!({ "name": "fake" })).await;
        // A command as the outbox sends it: it reaches the fake, signed in or not.
        let id = Uuid::new_v4();
        let movement = json!({
            "fromAccountId": "a0000000-0000-4000-8000-000000000001",
            "toAccountId": null,
            "amountCents": 4100000,
            "description": "Test market",
            "categoryId": "c0000000-0000-4000-8000-000000000001",
            "requestRef": id,
        });
        let answer = mcp
            .call("homefund", "record_movement", movement.clone(), Some(id))
            .await;
        // Like HomeFund: a retry with the same command id gets the same answer; an input it can't take is refused.
        assert_eq!(
            mcp.call("homefund", "record_movement", movement, Some(id))
                .await
                .unwrap(),
            answer.unwrap()
        );
        let refused = mcp
            .call("homefund", "record_movement", json!({}), None)
            .await;
        assert!(
            matches!(refused, Err(PortError::Failed(e)) if e.contains("requestRef es obligatorio"))
        );

        let held = app.state::<Arc<HeldNotifier>>();
        held.set_recording(true).unwrap();
        notify(&app, "during the meeting");
        held.set_recording(false).unwrap();

        let state: Value =
            serde_json::from_str(&call(&client, "read_state", json!({})).await).unwrap();
        assert_eq!(state["scenario"], "fake");
        assert_eq!(state["history"], json!([]));
        for (module, url) in state["servers"].as_object().unwrap() {
            let fake = url.as_str().unwrap();
            assert!(
                fake.starts_with("http://127.0.0.1:") && fake.ends_with(module),
                "{module}: {fake}"
            );
        }
        let received = &state["fakesReceived"]["homefund"][0];
        assert_eq!(received["tool"], "record_movement");
        assert_eq!(received["arguments"]["amountCents"], 4100000);
        assert_eq!(received["commandId"], json!(id));
        let notifications = state["notifications"].as_array().unwrap();
        assert_eq!(
            notifications
                .iter()
                .map(|n| (n["title"].as_str().unwrap(), n["held"].as_bool().unwrap()))
                .collect::<Vec<_>>(),
            [("during the meeting", true)]
        );

        // A command left pending in the test run is forgotten on the way out, never sent to the real app.
        let pending = Command::new("homefund", "expense", json!({}));
        store.push_outbox(&pending).await.unwrap();
        testing::stop(app.handle()).await.unwrap();
        let left = store.history().await.unwrap();
        assert_eq!(
            left.iter().map(|e| e.command.id).collect::<Vec<_>>(),
            [own.id]
        );
        assert_eq!(mcp.app_url("homefund").unwrap(), REAL_HOMEFUND);
        // The open session dies with the activation.
        let params = CallToolRequestParams::new("read_state".to_string());
        assert!(client.call_tool(params).await.is_err());
        assert!(connect(&started.url, &started.key).await.is_none());
    };
    block_on(async { tokio::time::timeout(Duration::from_secs(30), run).await })
        .expect("the test MCP hung");
    drop(app);
    let _ = std::fs::remove_dir_all(&dir);
}
