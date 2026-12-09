//! HomeFund's email webhook, the one the uploader posts to: `POST <homefund>/api/webhooks/email` with
//! `{ subject, text, html }`; HomeFund cuts it into one Inbox delivery (RF-14).

use std::sync::Arc;
use std::time::Duration;

use reqwest::{Client, StatusCode};

use super::supabase::SupabaseAuth;
use crate::ports::PortError;
use crate::ports::mail::Email;

const TIMEOUT: Duration = Duration::from_secs(30);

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
    /// 422 (HomeFund will never take this message) is `Failed`; anything else that isn't 2xx waits
    /// (`Unavailable`), as in the uploader.
    pub async fn deliver(&self, email: &Email) -> Result<(), PortError> {
        let token = self.auth.access_token().await?;
        match self.post(&token, email).await? {
            StatusCode::UNAUTHORIZED => {
                let token = self.auth.refresh(&token).await?;
                match self.post(&token, email).await? {
                    StatusCode::UNAUTHORIZED => {
                        Err(PortError::SignInRequired("homefund email webhook".into()))
                    }
                    status => outcome(status),
                }
            }
            status => outcome(status),
        }
    }

    async fn post(&self, token: &str, email: &Email) -> Result<StatusCode, PortError> {
        self.http
            .post(&self.url)
            .bearer_auth(token)
            .json(email)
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
        StatusCode::UNPROCESSABLE_ENTITY => Err(PortError::Failed("homefund: 422".into())),
        status => Err(PortError::Unavailable(format!("homefund: {status}"))),
    }
}
