//! `meeting-audio://localhost/<id>`: the detail's player streams a meeting's audio from here, a byte range at a
//! time, instead of getting the whole WAV through a command. Only meetings' folders are reachable: the path must
//! be a meeting's id. Only Nexus's own page asks: an embedded website's webview gets nothing (RNF-08).

use std::borrow::Cow;

use tauri::http::{Request, Response, StatusCode, header};
use tauri::{Manager, Runtime, UriSchemeContext, UriSchemeResponder};
use uuid::Uuid;

use crate::modules::meetings::player;
use crate::modules::meetings::runtime::Root;

pub const SCHEME: &str = "meeting-audio";
/// The most one answer carries: the webview asks again for the rest.
const MOST: u64 = 2 * 1024 * 1024;

pub fn serve<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    if ctx.webview_label() != crate::main_window::LABEL {
        return responder.respond(status(StatusCode::FORBIDDEN));
    }
    let root = ctx.app_handle().try_state::<Root>().map(|r| r.0.clone());
    // Reading the disk off the webview's thread.
    std::thread::spawn(move || {
        let id = request.uri().path().trim_matches('/').parse::<Uuid>().ok();
        let range = request
            .headers()
            .get(header::RANGE)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned);
        let response = match (root, id) {
            (Some(root), Some(id)) => answer(&root, id, range.as_deref()),
            _ => status(StatusCode::NOT_FOUND),
        };
        responder.respond(response);
    });
}

fn answer(root: &std::path::Path, id: Uuid, range: Option<&str>) -> Response<Cow<'static, [u8]>> {
    let audio = match player::open(root, id) {
        Ok(Some(audio)) => audio,
        Ok(None) => return status(StatusCode::NOT_FOUND),
        Err(e) => {
            log::warn!("meeting {id}: its audio couldn't be read: {e}");
            return status(StatusCode::INTERNAL_SERVER_ERROR);
        }
    };
    let size = audio.size();
    let not_satisfiable = || {
        Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{size}"))
            .body(Cow::Borrowed(&[][..]))
            .expect("a fixed response always builds")
    };
    let Some(start) = range.map_or(Some(0), first_byte).filter(|&s| s < size) else {
        return not_satisfiable();
    };
    let end = range
        .and_then(last_byte)
        .map_or(size, |last| last.saturating_add(1))
        .min(size)
        .min(start + MOST);
    // `bytes=100-50`: an end before the start would underflow the reads (an abort in release).
    if end <= start {
        return not_satisfiable();
    }
    match audio.read(start, end) {
        Ok(bytes) => Response::builder()
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_TYPE, "audio/wav")
            .header(header::ACCEPT_RANGES, "bytes")
            .header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{}/{size}", end - 1),
            )
            .header(header::CONTENT_LENGTH, bytes.len())
            .body(Cow::Owned(bytes))
            .expect("a range response always builds"),
        Err(e) => {
            log::warn!("meeting {id}: its audio couldn't be read: {e}");
            status(StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}

/// `bytes=a-b` or `bytes=a-`; a suffix range (`bytes=-n`) isn't asked for by the webview's player.
fn first_byte(range: &str) -> Option<u64> {
    range
        .strip_prefix("bytes=")?
        .split('-')
        .next()?
        .trim()
        .parse()
        .ok()
}

fn last_byte(range: &str) -> Option<u64> {
    range
        .strip_prefix("bytes=")?
        .split('-')
        .nth(1)?
        .trim()
        .parse()
        .ok()
}

fn status(code: StatusCode) -> Response<Cow<'static, [u8]>> {
    Response::builder()
        .status(code)
        .body(Cow::Borrowed(&[][..]))
        .expect("a status response always builds")
}
