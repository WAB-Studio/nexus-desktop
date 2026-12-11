use async_trait::async_trait;
use serde::Serialize;

use super::PortError;

/// A message as HomeFund's email webhook reads it: the subject and both bodies, never logged (RNF-11).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Email {
    pub subject: String,
    pub text: String,
    pub html: String,
    /// The `Message-ID` header: a receipt that reached two mailboxes has the same one, so it is sent once.
    #[serde(skip)]
    pub message_id: Option<String>,
}

/// One mailbox the person connected (a Gmail account), read-only.
#[async_trait]
pub trait Mailbox: Send + Sync {
    /// The ids of the messages matching a Gmail search (`from:… after:<unix seconds>`).
    async fn search(&self, query: &str) -> Result<Vec<String>, PortError>;
    async fn read(&self, id: &str) -> Result<Email, PortError>;
}
