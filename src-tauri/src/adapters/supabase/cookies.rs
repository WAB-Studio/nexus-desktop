//! The session cookie `@supabase/ssr` reads on the apps' websites, so an embedded site opens signed in (RF-08).

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde_json::json;
use url::Url;

use super::auth::{FreshToken, now};

/// `@supabase/ssr`'s `MAX_CHUNK_SIZE`: a longer value is split into `<name>.0`, `<name>.1`…
const MAX_CHUNK: usize = 3180;
/// Chunk names cleared when not written, so a leftover chunk never joins the new value.
const CLEARED_CHUNKS: usize = 5;

/// Cookie name → value, or `None` to delete that cookie.
pub fn session_cookies(project_url: &str, token: &FreshToken) -> Vec<(String, Option<String>)> {
    // `sb-<project ref>-auth-token`: the ref is the first label of the project's host.
    let host = Url::parse(project_url)
        .ok()
        .and_then(|url| url.host_str().map(str::to_owned))
        .unwrap_or_default();
    let name = format!(
        "sb-{}-auth-token",
        host.split('.').next().unwrap_or_default()
    );
    // Only the access token. With the real refresh token the site would rotate it on its own, and Supabase
    // signs the whole session out when a rotated token is used again (by Nexus). Nexus writes a new cookie
    // before this one expires instead.
    let session = json!({
        "access_token": token.access_token,
        "token_type": "bearer",
        "expires_in": token.expires_at.saturating_sub(now()),
        "expires_at": token.expires_at,
        "refresh_token": "",
    });
    // base64url is plain ASCII, so splitting the bytes never cuts a character.
    let value = format!("base64-{}", URL_SAFE_NO_PAD.encode(session.to_string()));
    let chunks: Vec<String> = if value.len() <= MAX_CHUNK {
        Vec::new()
    } else {
        value
            .as_bytes()
            .chunks(MAX_CHUNK)
            .map(|chunk| String::from_utf8_lossy(chunk).into_owned())
            .collect()
    };
    let mut cookies = vec![(name.clone(), chunks.is_empty().then_some(value))];
    cookies.extend(
        (0..CLEARED_CHUNKS.max(chunks.len()))
            .map(|i| (format!("{name}.{i}"), chunks.get(i).cloned())),
    );
    cookies
}
