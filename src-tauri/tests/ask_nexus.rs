//! Test plan, RF-05: a question is answered from the apps, streamed, with its sources and never as a card; while
//! answering, Claude reaches the apps only through Nexus's read server, which lists and runs only the tools the
//! app marks read-only, so a write is refused before it reaches the app. RF-71 to RF-73: the PC's tools come with
//! every phrase and act at once, and closing a window is refused there (it is a card). Fake interpreter, fake apps,
//! fake PC.

mod common;

use std::collections::BTreeMap;
use std::io::Cursor;
use std::sync::{Arc, Mutex, RwLock};

use async_trait::async_trait;
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use common::{FakeSecrets, temp_store};
use nexus_lib::adapters::claude::{McpServer, servers_for};
use nexus_lib::adapters::mcp::pc::PcServer;
use nexus_lib::adapters::mcp::reads::Reads;
use nexus_lib::adapters::mcp::screen::ScreenServer;
use nexus_lib::adapters::mcp::{McpConnector, McpServers};
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::adapters::windows::desktop::Frame;
use nexus_lib::core::command::Draft;
use nexus_lib::core::module::ModuleSpec;
use nexus_lib::core::propose::{BarReply, propose};
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::modules::{homefund, meetings};
use nexus_lib::ports::pc::Computer;
use nexus_lib::ports::{Answer, Image, Interpretation, Interpreter, PortError, Source};
use nexus_lib::screen::HeldScreen;
use nexus_lib::testing::fakes::{self, Fakes};
use nexus_lib::testing::pc::FakeComputer;
use rmcp::RoleClient;
use rmcp::model::{CallToolRequestParams, CallToolResult, ClientConfig};
use rmcp::service::{RunningService, ServiceExt};
use rmcp::transport::StreamableHttpClientTransport;
use rmcp::transport::streamable_http_client::StreamableHttpClientTransportConfig;
use serde_json::{Map, Value, json};
use tauri::async_runtime::{block_on, spawn};

async fn connect(server: &McpServer) -> RunningService<RoleClient, ClientConfig> {
    let config = StreamableHttpClientTransportConfig::with_uri(server.url.as_str())
        .auth_header(server.token.as_str());
    let transport = StreamableHttpClientTransport::from_config(config);
    ClientConfig::default().serve(transport).await.unwrap()
}

async fn call(client: &RunningService<RoleClient, ClientConfig>, tool: &str) -> CallToolResult {
    call_with(client, tool, json!({})).await
}

async fn call_with(
    client: &RunningService<RoleClient, ClientConfig>,
    tool: &str,
    arguments: Value,
) -> CallToolResult {
    let arguments: Map<String, Value> = serde_json::from_value(arguments).unwrap();
    let params = CallToolRequestParams::new(tool.to_string()).with_arguments(arguments);
    client.call_tool(params).await.unwrap()
}

/// A tool's answer, as Claude reads it.
fn answer(result: &CallToolResult) -> Value {
    serde_json::from_str(&result.content[0].as_text().expect("text").text).unwrap()
}

/// Claude answering a question: it tries a write, then reads, and writes its answer in two pieces.
struct Asker {
    servers: Vec<McpServer>,
    /// Whether the write was refused, and the tools it was offered.
    seen: Mutex<Option<(bool, Vec<String>)>>,
}

#[async_trait]
impl Interpreter for Asker {
    async fn interpret(
        &self,
        _: &str,
        _: Option<&Image>,
        _: Option<&Draft>,
        _: &[ModuleSpec],
        _: bool,
        piece: &(dyn for<'a> Fn(&'a str) + Send + Sync),
    ) -> Result<Interpretation, PortError> {
        let homefund = self.servers.iter().find(|s| s.name == homefund::ID);
        let client = connect(homefund.unwrap()).await;
        let tools = client.list_all_tools().await.unwrap();
        let tools = tools.into_iter().map(|t| t.name.to_string()).collect();
        let refused = call(&client, "record_movement").await.is_error == Some(true);
        *self.seen.lock().unwrap() = Some((refused, tools));
        let read = call(&client, "list_movements").await;
        assert_ne!(read.is_error, Some(true), "a read is answered");
        piece("Gastaste ");
        piece("$45.900 COP.");
        Ok(Interpretation::Answer(Answer {
            text: "Gastaste $45.900 COP.".into(),
            sources: vec![Source {
                module: homefund::ID.into(),
                label: "Movimientos de diciembre".into(),
            }],
        }))
    }
}

#[test]
fn a_question_is_answered_by_reading_only() {
    block_on(async {
        let fakes = Arc::new(Fakes::default());
        let (base, _fakes) = fakes::serve(fakes.clone()).await.unwrap();
        let config = SupabaseConfig {
            url: "http://127.0.0.1:9".into(),
            publishable_key: "sb_publishable_test".into(),
        };
        let auth = Arc::new(SupabaseAuth::new(config, Arc::new(FakeSecrets::default())));
        let apps = BTreeMap::from([(homefund::ID.to_string(), "http://127.0.0.1:9".to_string())]);
        let servers = Arc::new(McpServers::new(apps, auth));
        servers.use_fakes(Some(base));
        // Declares HomeFund's queries, as `modules::connect` does.
        let _connector = McpConnector::new(homefund::ID, homefund::TOOLS, servers.clone());
        // RF-57: the frame grabbed when the bar opened, until Claude takes it.
        let held = Arc::new(HeldScreen::default());
        held.hold(Frame {
            width: 3200,
            height: 1800,
            rgba: vec![200; 3200 * 1800 * 4],
        });
        let shared = Arc::new(Mutex::new(0));
        let screen = ScreenServer {
            held: held.clone(),
            on_shared: Arc::new({
                let shared = shared.clone();
                move |_| *shared.lock().unwrap() += 1
            }),
        };
        // RF-71 to RF-73: the PC, and the Nexus views it was asked to open.
        let computer = Arc::new(FakeComputer::default());
        let views = Arc::new(Mutex::new(Vec::<String>::new()));
        let pc = PcServer {
            computer: Arc::new({
                let computer = computer.clone();
                move || computer.clone() as Arc<dyn Computer>
            }),
            navigate: Arc::new({
                let views = views.clone();
                move |view: &str, _: Option<&str>| {
                    views.lock().unwrap().push(view.to_string());
                    Ok::<(), PortError>(())
                }
            }),
        };
        let (reads, listener) =
            Reads::new(servers, Some(temp_store()), screen, None, Some(pc)).unwrap();
        spawn(reads.clone().serve(listener));

        let mut registry = ModuleRegistry::default();
        registry.register(homefund::spec(String::new()));
        registry.register(meetings::spec());
        let registry = RwLock::new(registry);
        let asker = Asker {
            servers: reads.for_claude(|_| true, true),
            seen: Mutex::default(),
        };
        let pieces = Mutex::new(String::new());
        let piece = |text: &str| pieces.lock().unwrap().push_str(text);
        let question = "¿cuánto gasté en el mercado?";
        let reply = propose(question, None, None, None, None, &asker, &registry, &piece).await;

        // An answer with its source, streamed, and no card.
        let Ok(BarReply::Answer(reply_answer)) = reply else {
            panic!("expected an answer, got {reply:?}");
        };
        assert_eq!(*pieces.lock().unwrap(), reply_answer.text);
        assert_eq!(reply_answer.sources[0].module, homefund::ID);

        // Only read-only tools were offered and the write was refused before reaching the app.
        let (refused, tools) = asker.seen.lock().unwrap().clone().unwrap();
        assert!(refused, "the write was refused");
        assert!(tools.contains(&"list_movements".to_string()));
        assert!(!tools.iter().any(|t| t == "record_movement"));
        let received = fakes.received();
        let called: Vec<&str> = received[homefund::ID]
            .iter()
            .filter_map(|call| call["tool"].as_str())
            .collect();
        assert!(called.contains(&"list_movements"));
        assert!(!called.contains(&"record_movement"), "{called:?}");

        // The meetings are read in process, through the same local server and key.
        let servers = reads.for_claude(|_| true, true);
        let meetings = servers.iter().find(|s| s.name == meetings::ID).unwrap();
        let listed = call(&connect(meetings).await, "list_meetings").await;
        assert_ne!(listed.is_error, Some(true));
        assert_eq!(listed.structured_content, Some(json!({ "meetings": [] })));

        // RF-57: Claude's `capture_screen` call gets the held frame, scaled to its long edge, once; the bar is told.
        let screen = servers.iter().find(|s| s.name == "screen").unwrap();
        let client = connect(screen).await;
        let taken = call(&client, "capture_screen").await;
        let image = taken.content[0].as_image().expect("an image");
        let png = BASE64.decode(&image.data).unwrap();
        let info = png::Decoder::new(Cursor::new(png)).read_info().unwrap();
        assert_eq!((info.info().width, info.info().height), (1066, 600));
        assert_eq!(*shared.lock().unwrap(), 1);
        assert_eq!(call(&client, "capture_screen").await.is_error, Some(true));
        assert!(
            !reads
                .for_claude(|_| true, false)
                .iter()
                .any(|s| s.name == "screen")
        );
        // The phrase gets the screen with its offered modules' servers: the screen is no module.
        let offered = servers_for(&servers, &[homefund::spec(String::new())]);
        assert!(offered.iter().any(|s| s.name == "screen"));
        assert!(!offered.iter().any(|s| s.name == meetings::ID));

        // RF-71 to RF-73: the PC's tools come with every phrase too, and act at once on the (fake) PC.
        assert!(offered.iter().any(|s| s.name == "pc"));
        let client = connect(servers.iter().find(|s| s.name == "pc").unwrap()).await;
        let opened = call_with(&client, "open", json!({ "name": "spotify" })).await;
        assert_eq!(answer(&opened), json!({ "opened": "Spotify" }));
        // Several fit: Claude gets them to ask which, and nothing opens.
        let several = call_with(&client, "open", json!({ "name": "visual studio" })).await;
        assert_eq!(
            answer(&several),
            json!({ "candidates": ["Visual Studio Code", "Visual Studio 2022"] })
        );
        let paused = call_with(&client, "media", json!({ "action": "play_pause" })).await;
        assert_ne!(paused.is_error, Some(true));
        call_with(&client, "clipboard_write", json!({ "text": "hola" })).await;
        assert_eq!(
            answer(&call(&client, "clipboard_read").await),
            json!({ "text": "hola" })
        );
        call_with(&client, "nexus", json!({ "view": "inbox" })).await;
        assert_eq!(*views.lock().unwrap(), ["inbox"]);
        // Closing needs the person's yes: never this tool, only the pc.close_window card.
        let closed = call_with(&client, "window", json!({ "action": "close" })).await;
        assert_eq!(closed.is_error, Some(true));
        assert_eq!(computer.done(), ["open Spotify", "media PlayPause"]);

        // Without the key, nothing is read.
        let stranger = McpServer {
            token: "wrong".into(),
            ..meetings.clone()
        };
        let config = StreamableHttpClientTransportConfig::with_uri(stranger.url.as_str())
            .auth_header(stranger.token.as_str());
        let transport = StreamableHttpClientTransport::from_config(config);
        assert!(ClientConfig::default().serve(transport).await.is_err());
    });
}
