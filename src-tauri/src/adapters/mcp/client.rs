use std::error::Error;
use std::time::Duration;

use rmcp::RoleClient;
use rmcp::model::{CallToolRequestParams, ClientConfig, RequestMetaObject, Tool};
use rmcp::service::{ClientInitializeError, RunningService, ServiceError, ServiceExt};
use rmcp::transport::StreamableHttpClientTransport;
use rmcp::transport::streamable_http_client::{
    StreamableHttpClientTransportConfig, StreamableHttpError,
};
use serde_json::{Map, Value, json};
use uuid::Uuid;

use crate::ports::PortError;

const TIMEOUT: Duration = Duration::from_secs(20);

/// Where the command id travels: the apps' write tools deduplicate by it (shelf S03).
const COMMAND_ID_META: &str = "nexus/commandId";

/// One MCP session per call: connect, call the tool, close. A 401 is `SignInRequired`; network, other HTTP
/// errors (503 included) and timeouts are `Unavailable` (the person or a background job retries); a tool or JSON-RPC error is `Failed`.
pub async fn call_tool(
    url: &str,
    token: &str,
    tool: &str,
    arguments: Value,
    command_id: Option<Uuid>,
) -> Result<Value, PortError> {
    let Value::Object(arguments) = arguments else {
        return Err(PortError::Failed(format!(
            "{tool}: arguments must be an object"
        )));
    };
    let mut params = CallToolRequestParams::new(tool.to_string()).with_arguments(arguments);
    params.meta = command_id
        .map(|id| RequestMetaObject::from(Map::from_iter([(COMMAND_ID_META.into(), json!(id))])));

    let call = async {
        let client = connect(url, token).await?;
        let result = client.call_tool(params).await;
        // Closing is best effort: the result is already in hand, and the server ends an idle session itself.
        let _ = client.cancel().await;
        result.map_err(|e| match e {
            ServiceError::McpError(e) => PortError::Failed(e.message.to_string()),
            e => transport_error(&e),
        })
    };
    let result = tokio::time::timeout(TIMEOUT, call)
        .await
        .map_err(|_| PortError::Unavailable(format!("{tool}: timed out")))??;

    let text = result
        .content
        .iter()
        .filter_map(|c| c.as_text().map(|t| t.text.as_str()))
        .collect::<Vec<_>>()
        .join("\n");
    if result.is_error == Some(true) {
        // Shelf S03: a refusal's first block is `{"error", "code"}`. `failed` is the app's own fault, so the
        // same command id is retried; `otherTool` and `badCommandId` never succeed. `error` is never parsed.
        let first = result.content.first().and_then(|c| c.as_text());
        let code = first.and_then(|t| serde_json::from_str::<Value>(&t.text).ok());
        return Err(match code.as_ref().and_then(|v| v["code"].as_str()) {
            Some("failed") => PortError::Unavailable(text),
            _ => PortError::Failed(text),
        });
    }
    Ok(result
        .structured_content
        .unwrap_or_else(|| serde_json::from_str(&text).unwrap_or(Value::String(text))))
}

/// The app's tools as its `tools/list` gives them, read-only flags included (RF-05).
pub async fn list_tools(url: &str, token: &str) -> Result<Vec<Tool>, PortError> {
    let list = async {
        let client = connect(url, token).await?;
        let tools = client.list_all_tools().await;
        // Best effort, as in `call_tool`: the list is already in hand.
        let _ = client.cancel().await;
        tools.map_err(|e| match e {
            ServiceError::McpError(e) => PortError::Failed(e.message.to_string()),
            e => transport_error(&e),
        })
    };
    tokio::time::timeout(TIMEOUT, list)
        .await
        .map_err(|_| PortError::Unavailable("tools/list: timed out".into()))?
}

async fn connect(
    url: &str,
    token: &str,
) -> Result<RunningService<RoleClient, ClientConfig>, PortError> {
    let config = StreamableHttpClientTransportConfig::with_uri(url).auth_header(token);
    ClientConfig::default()
        .serve(StreamableHttpClientTransport::from_config(config))
        .await
        .map_err(|e| match &e {
            ClientInitializeError::TransportError { error, .. } => transport_error(error),
            e => PortError::Unavailable(e.to_string()),
        })
}

/// rmcp hides the HTTP status inside its error chain: a 401 with a challenge is `AuthRequired`, one
/// without is an unexpected response that starts with the status. (`ClientInitializeError` doesn't link
/// its transport error as `source`, so the caller passes it in.)
fn transport_error(error: &(dyn Error + 'static)) -> PortError {
    let mut source = Some(error);
    while let Some(e) = source {
        if let Some(http) = e.downcast_ref::<StreamableHttpError<reqwest::Error>>()
            && is_unauthorized(http)
        {
            return PortError::SignInRequired(error.to_string());
        }
        source = e.source();
    }
    PortError::Unavailable(error.to_string())
}

fn is_unauthorized(error: &StreamableHttpError<reqwest::Error>) -> bool {
    match error {
        StreamableHttpError::AuthRequired(_) => true,
        StreamableHttpError::UnexpectedServerResponse(message) => message.starts_with("HTTP 401"),
        _ => false,
    }
}
