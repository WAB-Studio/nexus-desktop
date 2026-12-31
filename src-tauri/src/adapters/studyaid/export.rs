//! All of the student's data, as the server packs it: a .tar.gz, which may be of gigabytes.

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;
use std::time::Duration;

use reqwest::{Method, Response};
use tokio::time::timeout;

use super::{Backend, StudyAidError, refusal, unreachable};

const PATH: &str = "/api/account/export";
/// With nothing said: the server reads the student's whole database before the first byte.
const STALL: Duration = Duration::from_secs(60);

/// Written beside `path`, which it only takes once whole.
pub async fn save(backend: &Backend, path: &Path) -> Result<(), StudyAidError> {
    let address = backend.api(PATH)?;
    let open = backend.open(Method::GET, &address, |request| request);
    let response = timeout(STALL, open)
        .await
        .map_err(|_| StudyAidError::Unreachable)??;
    let status = response.status();
    if !status.is_success() {
        let body = response.bytes().await.map_err(unreachable)?;
        return Err(refusal(status.as_u16(), &body));
    }
    let part = path.with_extension("part");
    let saved = write(response, &part).await;
    let saved = saved.and_then(|()| fs::rename(&part, path).map_err(not_written));
    if saved.is_err() {
        let _ = fs::remove_file(&part);
    }
    saved
}

async fn write(mut response: Response, part: &Path) -> Result<(), StudyAidError> {
    let mut file = File::create(part).map_err(not_written)?;
    loop {
        let chunk = timeout(STALL, response.chunk()).await;
        let chunk = chunk.map_err(|_| StudyAidError::Unreachable)?;
        // One the server could not make whole ends in an error too.
        match chunk.map_err(unreachable)? {
            Some(chunk) => file.write_all(&chunk).map_err(not_written)?,
            None => return file.sync_all().map_err(not_written),
        }
    }
}

fn not_written(error: io::Error) -> StudyAidError {
    log::error!("studyAid: the student's data was not written: {error}");
    StudyAidError::Failed
}
