use std::time::Duration;

use rmcp::model::{CallToolRequestParams, ClientConfig, RequestMetaObject};
use rmcp::service::{ServiceError, ServiceExt};
use rmcp::transport::StreamableHttpClientTransport;
use rmcp::transport::streamable_http_client::StreamableHttpClientTransportConfig;
use serde_json::{Map, Value, json};
use uuid::Uuid;

use super::Endpoint;
use crate::ports::PortError;

const TIMEOUT: Duration = Duration::from_secs(20);

/// Where the command id travels: no app deduplicates by it yet, but it is in every call's `_meta`.
const COMMAND_ID_META: &str = "nexus/commandId";

/// One MCP session per call: connect, call the tool, close. Network, HTTP errors (5xx, 401) and timeouts are
/// `Unavailable` (the queue retries); a tool or JSON-RPC error is `Failed`.
pub async fn call_tool(
    endpoint: &Endpoint,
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
    let config = StreamableHttpClientTransportConfig::with_uri(endpoint.url.as_str())
        .auth_header(&endpoint.bearer);

    let call = async {
        let client = ClientConfig::default()
            .serve(StreamableHttpClientTransport::from_config(config))
            .await
            .map_err(|e| PortError::Unavailable(e.to_string()))?;
        let result = client.call_tool(params).await;
        // Closing is best effort: the result is already in hand.
        let _ = client.cancel().await;
        result.map_err(|e| match e {
            ServiceError::McpError(e) => PortError::Failed(e.message.to_string()),
            e => PortError::Unavailable(e.to_string()),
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
        return Err(PortError::Failed(text));
    }
    Ok(result
        .structured_content
        .unwrap_or_else(|| serde_json::from_str(&text).unwrap_or(Value::String(text))))
}
