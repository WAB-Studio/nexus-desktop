//! studyAid's sounds and images (RF-35), for the page's `<audio>` and `<img>`: `studyaid-media://localhost/api/…`. Each
//! answer is whole or the part its player asks for. The server's 404 and 503 pass: the page then says or shows
//! something else.

use tauri::http::{Response, StatusCode, header};

use crate::adapters::studyaid::{ApiRequest, Backend, Reply, StudyAidError};
use crate::core::byte_range;

pub const SCHEME: &str = "studyaid-media";

/// `path`: with its query, as the page asked for it.
pub async fn answer(backend: &Backend, path: &str, range: Option<&str>) -> Response<Vec<u8>> {
    match backend.send(&ApiRequest::get(path)).await {
        Ok(reply) => of(reply, range),
        Err(StudyAidError::Failed) => status(StatusCode::NOT_FOUND),
        Err(StudyAidError::SignInRequired) => status(StatusCode::UNAUTHORIZED),
        Err(_) => status(StatusCode::SERVICE_UNAVAILABLE),
    }
}

fn of(reply: Reply, range: Option<&str>) -> Response<Vec<u8>> {
    if reply.status != 200 {
        // Its text is not for an `<audio>`.
        return status(StatusCode::from_u16(reply.status).unwrap_or(StatusCode::BAD_GATEWAY));
    }
    // Nothing else of the server is shown by its address.
    if !reply.kind.starts_with("audio/") && !reply.kind.starts_with("image/") {
        return status(StatusCode::NOT_FOUND);
    }
    let size = reply.body.len() as u64;
    let Some((start, end)) = byte_range::asked(range, size) else {
        return Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{size}"))
            .body(Vec::new())
            .expect("a fixed response always builds");
    };
    let answer = Response::builder()
        .header(header::CONTENT_TYPE, reply.kind)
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
        .body(reply.body[start as usize..end as usize].to_vec())
        // A content type that is no header value.
        .unwrap_or_else(|_| status(StatusCode::NOT_FOUND))
}

pub fn status(code: StatusCode) -> Response<Vec<u8>> {
    Response::builder()
        .status(code)
        .body(Vec::new())
        .expect("a status response always builds")
}
