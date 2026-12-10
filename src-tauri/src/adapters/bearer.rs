//! The key both local MCPs (the test one and Meetings') take in `Authorization: Bearer <key>` (RNF-06, RNF-08).

use axum::http::{HeaderMap, StatusCode, header};

use crate::ports::PortError;

/// 32 random bytes, in hex.
pub fn new_key() -> Result<String, PortError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| PortError::Failed(e.to_string()))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Compares in constant time, so the key can't be guessed one character at a time.
pub fn same(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0, |acc, (x, y)| acc | (x ^ y))
            == 0
}

/// A web page (an embedded site included) always sends `Origin`, so any request with one is refused; the rest
/// need a bearer key that `accepts` takes.
pub fn check(headers: &HeaderMap, accepts: impl FnOnce(&str) -> bool) -> Result<(), StatusCode> {
    if headers.contains_key(header::ORIGIN) {
        return Err(StatusCode::FORBIDDEN);
    }
    let bearer = headers
        .get(header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.strip_prefix("Bearer "));
    match bearer {
        Some(key) if accepts(key) => Ok(()),
        _ => Err(StatusCode::UNAUTHORIZED),
    }
}
