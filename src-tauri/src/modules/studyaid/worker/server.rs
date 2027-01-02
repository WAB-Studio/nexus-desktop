//! What this PC tells the server as a computer, and how long it insists.

use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::de::{DeserializeOwned, IgnoredAny};
use serde_json::Value;
use tokio::time::{Instant, sleep, timeout};

use super::{FIRST_RETRY, MAX_RETRY, Worker};
use crate::adapters::studyaid::{StudyAidError, Verb};

/// The server's `COMPUTER_HEADER`.
const COMPUTER_HEADER: &str = "x-studyaid-computer";
/// An item or a result may carry documents and images.
const UPLOAD: Duration = Duration::from_secs(3 * 60);
/// Past it the server has cut whatever this PC had (`LEASE_MS`).
const LEASE: Duration = Duration::from_secs(10 * 60);
const CODE: Duration = Duration::from_secs(15);
const GOODBYE: Duration = Duration::from_secs(2);

impl Worker {
    /// Tells the server something of an item until it answers; `None` when it no longer wants it, or cannot any more.
    pub(super) async fn ask<T: DeserializeOwned>(
        &self,
        id: &str,
        what: &str,
        body: &Value,
    ) -> Option<T> {
        let (started, mut wait) = (Instant::now(), FIRST_RETRY);
        loop {
            match self.post(&format!("{id}/{what}"), body, UPLOAD).await {
                Ok(answer) => return Some(answer),
                Err(e) if !passes(&e) || started.elapsed() > LEASE => {
                    log::info!("studyAid: {what} of item {id} not taken: {e}");
                    return None;
                }
                Err(_) => sleep(wait).await,
            }
            wait = (wait * 2).min(MAX_RETRY);
        }
    }

    pub(super) async fn post<T: DeserializeOwned>(
        &self,
        what: &str,
        body: &Value,
        limit: Duration,
    ) -> Result<T, StudyAidError> {
        self.as_computer(Verb::Post, &format!("/api/work/{what}"), Some(body), limit)
            .await
    }

    /// What the server answers only to a computer.
    async fn as_computer<T: DeserializeOwned>(
        &self,
        verb: Verb,
        path: &str,
        body: Option<&Value>,
        limit: Duration,
    ) -> Result<T, StudyAidError> {
        let fill = |request: reqwest::RequestBuilder| {
            let request = request
                .timeout(limit)
                .header(COMPUTER_HEADER, self.id.lock().unwrap().to_string());
            match body {
                Some(body) => request.json(body),
                None => request,
            }
        };
        let answer = self.backend.whole(verb.into(), path, fill).await?;
        let text = answer.accepted()?.json_text()?;
        serde_json::from_str(&text).map_err(|_| StudyAidError::Failed)
    }

    /// A code that lends this PC (`LendingCode`).
    pub async fn lending_code(&self) -> Result<Value, StudyAidError> {
        self.as_computer(Verb::Post, "/api/lending/code", None, CODE)
            .await
    }

    /// Goodbye: what it had is given up at once, instead of a minute and a half later.
    pub async fn leave(&self) {
        self.leaving.store(true, Ordering::SeqCst);
        let gone =
            self.as_computer::<IgnoredAny>(Verb::Delete, "/api/work/computer", None, GOODBYE);
        // The session may have to be renewed before it.
        match timeout(GOODBYE, gone).await {
            Ok(Ok(_)) => {}
            Ok(Err(e)) => log::info!("studyAid: no goodbye: {e}"),
            Err(_) => log::info!("studyAid: no goodbye in time"),
        }
    }
}

/// Whether asking again may help: the network or a deploy, and not what the server refuses.
pub(super) fn passes(error: &StudyAidError) -> bool {
    use StudyAidError::{Failed, Restarting, Unreachable};
    matches!(error, Unreachable | Restarting | Failed)
}
