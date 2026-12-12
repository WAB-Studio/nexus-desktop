//! The app with the test MCP on, every app on its fake, as `set_scenario` drives them.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError, RwLock};
use std::time::Duration;

use nexus_lib::adapters::mcp::McpServers;
use nexus_lib::adapters::session::Session;
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::core::outbox::{CommandStatus, Outbox};
use nexus_lib::modules::homefund::HomeFundConnector;
use nexus_lib::modules::meetings::service::Meetings;
use nexus_lib::modules::nodex::NodexConnector;
use nexus_lib::ports::audio::{AudioCapture, AudioSource, AudioStream};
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
use tauri::test::{MockRuntime, mock_builder, mock_context, noop_assets};
use uuid::Uuid;

use crate::common;

/// No microphone or app audio: the recordings are written as files.
pub struct NoCapture;

impl AudioCapture for NoCapture {
    fn open(&self, _: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        Err(PortError::Unavailable("no audio in this test".into()))
    }
}

struct Silent;

impl Notifier for Silent {
    fn notify(&self, _: Notification) -> Result<(), PortError> {
        Ok(())
    }
}

pub type Client = RunningService<RoleClient, ClientConfig>;

/// The app with the test MCP on, every app pointing to its fake, and a client holding the run's key.
pub struct Chaos {
    pub app: tauri::App<MockRuntime>,
    pub client: Arc<Client>,
    pub mcp: Arc<McpServers>,
    pub secrets: Arc<dyn SecretStore>,
    pub dir: PathBuf,
}

impl Chaos {
    pub async fn start() -> Self {
        let dir = std::env::temp_dir().join(format!("nexus-chaos-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let app = mock_builder().build(mock_context(noop_assets())).unwrap();
        let secrets: Arc<dyn SecretStore> = Arc::new(common::FakeSecrets::default());
        app.manage(RwLock::new(modules::registry(&dir)));
        let db = common::temp_store();
        app.manage(db.clone());
        app.manage::<Arc<dyn Store>>(db.clone());
        testing::setup(&app).unwrap();
        modules::meetings::runtime::manage_notifier(&app, Arc::new(Silent), || false);
        let meetings = Meetings::new(dir.join("app-meetings"), Arc::new(NoCapture), db);
        app.manage(Mutex::new(meetings));
        let config = SupabaseConfig {
            url: "http://127.0.0.1:9".into(),
            publishable_key: "sb_publishable_test".into(),
        };
        let supabase = Arc::new(SupabaseAuth::new(config, secrets.clone()));
        // Real addresses the test run replaces with the fakes; nothing ever reaches them.
        let apps = ["homefund", "nodex", "deepgram"]
            .map(|m| (m.to_string(), format!("https://{m}.invalid")))
            .into();
        let mcp = Arc::new(McpServers::new(apps, supabase.clone()));
        app.manage(Session {
            supabase,
            mcp: mcp.clone(),
        });
        adapters::claude::setup(&app, None).unwrap();
        let started = testing::start(app.handle()).await.unwrap();
        let config = StreamableHttpClientTransportConfig::with_uri(started.url.as_str())
            .auth_header(started.key);
        let transport = StreamableHttpClientTransport::from_config(config);
        let client = ClientConfig::default().serve(transport).await.unwrap();
        let chaos = Self {
            app,
            client: Arc::new(client),
            mcp,
            secrets,
            dir,
        };
        chaos.scenario("fake").await;
        chaos
    }

    pub async fn call(&self, tool: &str, args: Value) -> Value {
        let Value::Object(args) = args else { panic!() };
        let params = CallToolRequestParams::new(tool.to_string()).with_arguments(args);
        let result = self.client.call_tool(params).await.unwrap();
        assert_ne!(result.is_error, Some(true), "{tool}: {:?}", result.content);
        let text = &result.content[0].as_text().unwrap().text;
        serde_json::from_str(text).unwrap_or(Value::Null)
    }

    pub async fn scenario(&self, name: &str) {
        self.call("set_scenario", json!({ "name": name })).await;
    }

    /// How many times each command id reached `fake`'s `tool`.
    pub async fn applied(&self, fake: &str, tool: &str) -> BTreeMap<Uuid, usize> {
        let state = self.call("read_state", json!({})).await;
        let mut ids = BTreeMap::new();
        for call in state["fakesReceived"][fake]
            .as_array()
            .into_iter()
            .flatten()
        {
            if call["tool"] == tool {
                let id = serde_json::from_value(call["commandId"].clone()).unwrap();
                *ids.entry(id).or_default() += 1;
            }
        }
        ids
    }

    pub async fn uploads(&self) -> usize {
        let state = self.call("read_state", json!({})).await;
        state["fakesReceived"]["deepgram"]
            .as_array()
            .map_or(0, Vec::len)
    }

    pub fn open_store(&self) -> Arc<SqlCipherStore> {
        Arc::new(SqlCipherStore::open(&self.dir.join("nexus.db"), self.secrets.as_ref()).unwrap())
    }

    pub fn outbox(&self, store: &Arc<SqlCipherStore>) -> Outbox {
        let outbox = Outbox::new(store.clone());
        outbox.connect(Arc::new(HomeFundConnector::new(self.mcp.clone())));
        outbox.connect(Arc::new(NodexConnector::new(self.mcp.clone())));
        outbox
    }
}

/// One at a time: every mock app shares the test MCP's files in the same app data folder.
pub fn run(test: impl Future<Output = ()>) {
    static ONE: Mutex<()> = Mutex::new(());
    let _one = ONE.lock().unwrap_or_else(PoisonError::into_inner);
    block_on(async { tokio::time::timeout(Duration::from_secs(120), test).await })
        .expect("the chaos run hung");
}

pub async fn statuses(store: &SqlCipherStore) -> Vec<CommandStatus> {
    let history = store.history().await.unwrap();
    history.into_iter().map(|e| e.status).collect()
}
