//! What the student says, until the server has it and its words are where they go (RF-35): each block is here before it is
//! sent, encrypted and under the account that said it, so that nothing said is lost if Nexus closes. When to send it, and
//! the rest, is the page's (`ui/studyaid/voice/recording.ts`).

use std::fmt::Display;
use std::sync::Arc;

use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use tauri::{AppHandle, Manager};

use super::saves;
use crate::adapters::store::SqlCipherStore;
use crate::adapters::studyaid::{Backend, StudyAidError};

/// What is read here of a recording (`Recording`, `ui/studyaid/platform.ts`); the rest is kept as it came.
#[derive(Debug, Deserialize, Serialize)]
pub struct Recording {
    id: String,
    /// How many there are; the last one may still grow.
    blocks: u32,
    #[serde(flatten)]
    rest: Map<String, Value>,
}

fn place(app: &AppHandle) -> Result<(Arc<SqlCipherStore>, String), StudyAidError> {
    let account = saves::account(app).ok_or(StudyAidError::SignInRequired)?;
    Ok((app.state::<Arc<SqlCipherStore>>().inner().clone(), account))
}

fn failed(error: impl Display) -> StudyAidError {
    log::error!("studyAid: a recording: {error}");
    StudyAidError::Failed
}

pub fn all(app: &AppHandle) -> Result<Vec<Value>, StudyAidError> {
    let (store, account) = place(app)?;
    let all = store.recordings(&account).map_err(failed)?;
    (all.iter())
        .map(|about| serde_json::from_str(about).map_err(failed))
        .collect()
}

/// `wav`: its last block so far; empty, only what it is changes.
pub fn keep(app: &AppHandle, recording: &Recording, wav: &[u8]) -> Result<(), StudyAidError> {
    let (store, account) = place(app)?;
    let about = serde_json::to_string(recording).map_err(failed)?;
    let last = recording.blocks.checked_sub(1).filter(|_| !wav.is_empty());
    let last = last.map(|block| (block, wav));
    (store.keep_recording(&account, &recording.id, &about, last)).map_err(failed)
}

pub async fn send(
    app: &AppHandle,
    id: &str,
    block: u32,
    path: &str,
) -> Result<(), StudyAidError> {
    let (store, account) = place(app)?;
    let Some(wav) = store.block(&account, id, block).map_err(failed)? else {
        return Ok(());
    };
    let backend = app.state::<Arc<Backend>>().inner().clone();
    let put = backend.whole(Method::PUT, path, |request| request.body(wav.clone()));
    put.await?.accepted()?;
    store.forget_block(&account, id, block).map_err(failed)
}

pub fn forget(app: &AppHandle, id: &str) -> Result<(), StudyAidError> {
    let (store, account) = place(app)?;
    store.forget_recording(&account, id).map_err(failed)
}
