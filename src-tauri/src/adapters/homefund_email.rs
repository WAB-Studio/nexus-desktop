//! HomeFund's email webhook, the one the uploader posts to: `POST <homefund>/api/webhooks/email` with
//! `{ subject, text, html, external_ref }`; HomeFund cuts it into one Inbox delivery (RF-14) and drops a second one
//! with the same `external_ref` (the email's `Message-ID`, or Gmail's id without one; shelf S05).

use std::sync::Arc;
use std::time::Duration;

use reqwest::{Client, StatusCode};
use serde::Serialize;

use super::supabase::SupabaseAuth;
use crate::ports::PortError;
use crate::ports::mail::Email;

const TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Serialize)]
struct Body<'a> {
    #[serde(flatten)]
    email: &'a Email,
    external_ref: &'a str,
}

pub struct EmailWebhook {
    url: String,
    auth: Arc<SupabaseAuth>,
    http: Client,
}

impl EmailWebhook {
    /// `homefund`: the app's base URL.
    pub fn new(homefund: &str, auth: Arc<SupabaseAuth>) -> Self {
        Self {
            url: format!("{homefund}/api/webhooks/email"),
            auth,
            http: Client::new(),
        }
    }

    /// Signed with the session's access token; a 401 refreshes it once, a second one is `SignInRequired`.
    /// 422, 400 and 413 (HomeFund will never take this message) are `Failed`. 403 `no_account` (the person never opened
    /// HomeFund) and anything else that isn't 2xx wait (`Unavailable`): nothing is lost, the next round tries
    /// again. `message_id` (its `Message-ID`, or Gmail's id) lets HomeFund drop a message it already has.
    pub async fn deliver(&self, email: &Email, message_id: &str) -> Result<(), PortError> {
        let body = Body {
            email,
            external_ref: message_id,
        };
        let token = self.auth.access_token().await?;
        match self.post(&token, &body).await? {
            StatusCode::UNAUTHORIZED => {
                let token = self.auth.refresh(&token).await?;
                match self.post(&token, &body).await? {
                    StatusCode::UNAUTHORIZED => {
                        Err(PortError::SignInRequired("homefund email webhook".into()))
                    }
                    status => outcome(status),
                }
            }
            status => outcome(status),
        }
    }

    async fn post(&self, token: &str, body: &Body<'_>) -> Result<StatusCode, PortError> {
        self.http
            .post(&self.url)
            .bearer_auth(token)
            .json(body)
            .timeout(TIMEOUT)
            .send()
            .await
            .map(|response| response.status())
            .map_err(|e| PortError::Unavailable(format!("homefund: {e}")))
    }
}

fn outcome(status: StatusCode) -> Result<(), PortError> {
    match status {
        status if status.is_success() => Ok(()),
        // This message itself is refused (too big, malformed): retried, it would stop every round before the
        // receipts after it, forever.
        StatusCode::UNPROCESSABLE_ENTITY
        | StatusCode::BAD_REQUEST
        | StatusCode::PAYLOAD_TOO_LARGE => Err(PortError::Failed(format!("homefund: {status}"))),
        StatusCode::FORBIDDEN => Err(PortError::Unavailable(
            "homefund: no account yet; open HomeFund once".into(),
        )),
        status => Err(PortError::Unavailable(format!("homefund: {status}"))),
    }
}
