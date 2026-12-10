//! RF-33, RNF-06: the meetings MCP answers only with the key kept in the credential store; with no key or another
//! one it is 401, so no other program or Windows user on the PC reads the transcripts.

use std::sync::Arc;

use nexus_lib::modules::meetings::mcp;
use nexus_lib::ports::meeting_store::MeetingStore;
use rmcp::model::{CallToolRequestParams, ClientConfig};
use rmcp::service::ServiceExt;
use rmcp::transport::StreamableHttpClientTransport;
use rmcp::transport::streamable_http_client::StreamableHttpClientTransportConfig;
use serde_json::json;
use tauri::async_runtime::{block_on, spawn};
use tokio::net::TcpListener;

mod common;
use common::{FakeSecrets, temp_store};

#[test]
fn meetings_mcp_answers_only_with_its_key() {
    let secrets = FakeSecrets::default();
    let key = mcp::key(&secrets).unwrap();
    assert_eq!(key.len(), 64);
    assert_eq!(mcp::key(&secrets).unwrap(), key, "made once, then kept");

    block_on(async {
        let store: Arc<dyn MeetingStore> = temp_store();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/mcp", listener.local_addr().unwrap());
        let router = mcp::router(store, key.clone());
        spawn(async move { axum::serve(listener, router).await.unwrap() });

        let initialize = json!({
            "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {
                "protocolVersion": "2025-06-18", "capabilities": {},
                "clientInfo": { "name": "probe", "version": "1" },
            },
        });
        let http = reqwest::Client::new();
        for bearer in [None, Some("wrong"), Some(&key[1..])] {
            let mut request = http
                .post(&url)
                .header("Accept", "application/json, text/event-stream")
                .json(&initialize);
            if let Some(bearer) = bearer {
                request = request.bearer_auth(bearer);
            }
            assert_eq!(request.send().await.unwrap().status(), 401, "{bearer:?}");
        }

        let config = StreamableHttpClientTransportConfig::with_uri(url.as_str()).auth_header(key);
        let client = ClientConfig::default()
            .serve(StreamableHttpClientTransport::from_config(config))
            .await
            .unwrap();
        let listed = client
            .call_tool(CallToolRequestParams::new("list_meetings"))
            .await
            .unwrap();
        assert_ne!(listed.is_error, Some(true), "{:?}", listed.content);
    });
}
