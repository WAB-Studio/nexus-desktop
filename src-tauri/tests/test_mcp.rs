//! RNF-07: the test MCP turns on with every app on its fake, answers `set_scenario` and `read_state` only with the
//! key of this activation, and when it turns off the apps point back to the real servers.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, RwLock};

use nexus_lib::adapters::mcp::McpServers;
use nexus_lib::adapters::session::Session;
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::adapters::windows::audio_capture::WasapiCapture;
use nexus_lib::core::command::Command;
use nexus_lib::modules::meetings::service::Meetings;
use nexus_lib::ports::{PortError, SecretStore, Store};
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
    let store: Arc<dyn Store> =
        Arc::new(SqlCipherStore::open(&dir.join("nexus.db"), secrets.as_ref()).unwrap());
    app.manage(store.clone());
    testing::setup(&app).unwrap();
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
    adapters::claude::setup(&app).unwrap();
    app.manage(Mutex::new(Meetings::new(
        dir.join("meetings"),
        Arc::new(WasapiCapture),
    )));

    block_on(async {
        let started = testing::start(app.handle()).await.unwrap();
        assert!(started.url.starts_with("http://127.0.0.1:"));

        // Without the key, or with another one, there is no MCP.
        assert!(connect(&started.url, "").await.is_none());
        assert!(connect(&started.url, "wrong").await.is_none());

        let client = connect(&started.url, &started.key).await.unwrap();
        call(&client, "set_scenario", json!({ "name": "fake" })).await;
        // A command as the outbox sends it: it reaches the fake, signed in or not.
        let id = Uuid::new_v4();
        mcp.call(
            "homefund",
            "record_movement",
            json!({ "amountCents": 4100000 }),
            Some(id),
        )
        .await
        .unwrap();

        let state: Value =
            serde_json::from_str(&call(&client, "read_state", json!({})).await).unwrap();
        assert_eq!(state["scenario"], "fake");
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

        // A command left pending in the test run is forgotten on the way out, never sent to the real app.
        let pending = Command::new("homefund", "expense", json!({}));
        store.push_outbox(&pending).await.unwrap();
        testing::stop(app.handle()).await.unwrap();
        assert!(store.history().await.unwrap().is_empty());
        assert_eq!(mcp.app_url("homefund").unwrap(), REAL_HOMEFUND);
        // The open session dies with the activation.
        let params = CallToolRequestParams::new("read_state".to_string());
        assert!(client.call_tool(params).await.is_err());
        assert!(connect(&started.url, &started.key).await.is_none());
    });
    drop(app);
    let _ = std::fs::remove_dir_all(&dir);
}
