use std::time::Duration;

use rmcp::transport::auth::{AuthorizationRequest, OAuthState};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use crate::i18n;
use crate::ports::PortError;

/// Time the person has to sign in and approve in the browser.
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(300);

/// MCP OAuth as the apps serve it: discovery from `/mcp`, dynamic registration of a public client,
/// authorization code with PKCE (S256) back to a loopback redirect. Returns the bearer.
pub async fn authorize(server_url: &str, open: impl FnOnce(&str)) -> Result<String, PortError> {
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(failed)?;
    let redirect = format!("http://{}/callback", listener.local_addr().map_err(failed)?);

    let mut state = OAuthState::new(server_url, None).await.map_err(failed)?;
    state
        .start_authorization(AuthorizationRequest::new(&redirect).with_client_name("Nexus Desktop"))
        .await
        .map_err(failed)?;
    open(&state.get_authorization_url().await.map_err(failed)?);

    let path = tokio::time::timeout(SIGN_IN_TIMEOUT, callback(&listener))
        .await
        .map_err(|_| PortError::Failed("sign-in timed out".into()))??;
    let base = redirect.trim_end_matches("/callback");
    state
        .handle_callback_url(&format!("{base}{path}"))
        .await
        .map_err(failed)?;
    state.get_access_token().await.map_err(failed)
}

/// Waits for the browser to come back to `/callback` and answers it with a plain page.
async fn callback(listener: &TcpListener) -> Result<String, PortError> {
    loop {
        let (mut stream, _) = listener.accept().await.map_err(failed)?;
        let mut buffer = vec![0; 8192];
        let read = stream.read(&mut buffer).await.map_err(failed)?;
        let request = String::from_utf8_lossy(&buffer[..read]);
        // Request line: `GET /callback?code=…&state=… HTTP/1.1`.
        let Some(path) = request.split_whitespace().nth(1) else {
            continue;
        };
        if !path.starts_with("/callback?") {
            let _ = stream
                .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n")
                .await;
            continue;
        }
        let body = i18n::text("session.connectedPage");
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let _ = stream.write_all(response.as_bytes()).await;
        return Ok(path.to_string());
    }
}

fn failed(e: impl ToString) -> PortError {
    PortError::Failed(e.to_string())
}
