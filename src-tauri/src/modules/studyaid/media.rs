//! studyAid's sounds and images (RF-35), for the page's `<audio>` and `<img>`, at `studyaid-media://localhost/api/…`: as the
//! server has them, whole or the part its player asks for. The server's 404 passes, and what can't be had now is a 503: the
//! page then says or shows something else.

use tauri::http::{Response, StatusCode, header};

use crate::adapters::studyaid::{ApiRequest, Backend, StudyAidError};
use crate::core::byte_range;

pub const SCHEME: &str = "studyaid-media";

/// `path`: with its query, as the page asked for it. A sound that a computer has to make takes some seconds.
pub async fn answer(backend: &Backend, path: &str, range: Option<&str>) -> Response<Vec<u8>> {
    let reply = match backend.send(&ApiRequest::get(path)).await {
        Ok(reply) => reply,
        Err(StudyAidError::Failed) => return status(StatusCode::NOT_FOUND),
        Err(StudyAidError::SignInRequired) => return status(StatusCode::UNAUTHORIZED),
        Err(_) => return status(StatusCode::SERVICE_UNAVAILABLE),
    };
    if reply.status != 200 {
        // Its text is not for an `<audio>`.
        return status(StatusCode::from_u16(reply.status).unwrap_or(StatusCode::BAD_GATEWAY));
    }
    // Nothing else of the server is shown by its address.
    let plays = |kind: &&str| reply.kind.starts_with(kind);
    match ["image/", "audio/"].iter().any(plays) {
        true => shown(&reply.kind, &reply.body, range),
        false => status(StatusCode::NOT_FOUND),
    }
}

fn shown(kind: &str, body: &[u8], range: Option<&str>) -> Response<Vec<u8>> {
    let size = body.len() as u64;
    let Some((start, end)) = byte_range::asked(range, size) else {
        return Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{size}"))
            .body(Vec::new())
            .expect("a fixed response always builds");
    };
    let answer = Response::builder()
        .header(header::CONTENT_TYPE, kind)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::CONTENT_LENGTH, end - start);
    let answer = match range {
        None => answer,
        Some(_) => answer.status(StatusCode::PARTIAL_CONTENT).header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{}/{size}", end - 1),
        ),
    };
    answer
        .body(body[start as usize..end as usize].to_vec())
        // A content type that is no header value.
        .unwrap_or_else(|_| status(StatusCode::NOT_FOUND))
}

pub fn status(code: StatusCode) -> Response<Vec<u8>> {
    Response::builder()
        .status(code)
        .body(Vec::new())
        .expect("a status response always builds")
}
