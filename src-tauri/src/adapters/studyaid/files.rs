//! A file of an exercise on the server (`app/shared/work-files.ts`): read with its version, and saved over one.

use reqwest::{Method, Url};
use serde::Deserialize;
use serde_json::json;

use super::{Backend, StudyAidError};
use crate::modules::studyaid::saves::FileOf;

/// `VersionedFile`.
#[derive(Debug, Clone, Deserialize)]
pub struct Versioned {
    pub content: String,
    pub version: String,
}

/// What a save answered.
pub enum Saved {
    Now {
        version: String,
    },
    /// `FileConflict`: the server's file is of another version.
    Conflict {
        error: String,
        current: Versioned,
    },
}

/// `None`: there is no such file.
pub async fn read(backend: &Backend, file: &FileOf) -> Result<Option<Versioned>, StudyAidError> {
    match backend.read(&address(file)?).await {
        Err(StudyAidError::Refused { status: 404, .. }) => Ok(None),
        found => found.map(Some),
    }
}

pub async fn save(
    backend: &Backend,
    file: &FileOf,
    content: &str,
    base: Option<String>,
) -> Result<Saved, StudyAidError> {
    #[derive(Deserialize)]
    struct Now {
        version: String,
    }
    #[derive(Deserialize)]
    struct Conflict {
        error: String,
        current: Versioned,
    }
    let body = json!({ "content": content, "base": base });
    let path = address(file)?;
    let put = backend.whole(Method::PUT, &path, |request| request.json(&body));
    let reply = put.await?;
    if reply.status == 409
        && let Ok(Conflict { error, current }) = reply.json()
    {
        return Ok(Saved::Conflict { error, current });
    }
    let Now { version } = reply.accepted()?.json()?;
    Ok(Saved::Now { version })
}

/// `/api/exercises/:id/files/<path>`, encoded.
fn address(file: &FileOf) -> Result<String, StudyAidError> {
    // Left out of an address, they would lead to another file.
    if file.path.split('/').any(|part| matches!(part, "." | "..")) {
        return Err(StudyAidError::Failed);
    }
    let mut url = Url::parse("http://path").map_err(|_| StudyAidError::Failed)?;
    (url.path_segments_mut()
        .map_err(|()| StudyAidError::Failed)?)
    .extend(["api", "exercises", &file.exercise_id, "files"])
    .extend(file.path.split('/'));
    Ok(url.path().into())
}
