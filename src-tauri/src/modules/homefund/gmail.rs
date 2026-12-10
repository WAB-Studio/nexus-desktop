//! RF-14: the uploader's Gmail reader (`timelog-sync`, `aw_client/gmail_inbox.py`). Every round it searches the
//! receipts since the last one and sends each new message to HomeFund's Inbox once.

use std::fs;
use std::io;
use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::adapters::homefund_email::EmailWebhook;
use crate::ports::PortError;
use crate::ports::mail::Mailbox;

/// HomeFund's `BANK_EMAILS_GMAIL_QUERY` (shelf `apps/homefund/lib/gmail-filter.ts`), the search the uploader runs
/// today: banks and wallets, PSE and the gateways (Bold included), merchants' receipts by subject, minus offers,
/// statements and declined payments.
pub const QUERY: &str = concat!(
    "(from:(an.notificacionesbancolombia.com OR ayn.notificacionesbancolombia.com OR bancolombia.com.co",
    " OR nequi.com.co OR nu.com.co OR lulobank.com OR bancodebogota.com.co OR bancofalabella.com.co",
    " OR davivienda.com OR bbva.com.co OR daviplata.com OR achcolombia.com.co OR placetopay.com OR wompi.co",
    " OR wompi.com OR epayco.com OR payulatam.com OR bold.co OR ecollect.co)",
    " OR (from:mercadolibre.com.co subject:Compraste)",
    " OR (from:farmatodo.com subject:\"gracias por tu compra\")",
    " OR (from:claro.com.co subject:\"comprobante de pago\")",
    " OR (from:airbnb.com subject:\"tu recibo\"))",
    " -from:(info.lulobank.com OR soynu.com.co OR email.wompi.com OR somos.bold.co OR novedades.farmatodo.com",
    " OR experiencia.farmatodo.com)",
    " -subject:(extracto OR rechazada OR rechazado OR \"reporte de movimiento\")",
);

/// The uploader's default `gmail_minutes`.
pub const EVERY: Duration = Duration::from_secs(10 * 60);
/// A message that shows up a little after its date is still found; the ids already sent keep it from repeating.
const OVERLAP_SECONDS: u64 = 3600;
const SENT_KEPT: usize = 1000;
/// Gmail caps reads per minute per user.
const READ_SPACING: Duration = Duration::from_millis(200);

/// What was already read, kept in a local file: no message content, only Gmail ids.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Progress {
    /// Unix seconds; a new account starts at the moment it is first read and never backfills.
    after: u64,
    sent: Vec<String>,
}

impl Progress {
    pub fn new(now: u64) -> Self {
        Self {
            after: now,
            sent: Vec::new(),
        }
    }

    pub fn load(path: &Path) -> Option<Self> {
        serde_json::from_slice(&fs::read(path).ok()?).ok()
    }

    /// Through a temp file, so a crash never leaves half a list.
    pub fn save(&self, path: &Path) -> io::Result<()> {
        let temp = path.with_extension("tmp");
        fs::write(&temp, serde_json::to_vec(self)?)?;
        fs::rename(temp, path)
    }
}

/// One round: sends the new matches and returns how many HomeFund took. A message HomeFund will never take (422)
/// counts as read; anything that should be retried stops the round and keeps `after` where it was. The caller
/// saves `progress` whatever the result.
pub async fn forward_new(
    mailbox: &dyn Mailbox,
    inbox: &EmailWebhook,
    progress: &mut Progress,
    now: u64,
) -> Result<usize, PortError> {
    // The clock was ahead when `after` was saved and has been set right since: without this, no receipt would be
    // found until that date.
    if progress.after > now {
        progress.after = now.saturating_sub(OVERLAP_SECONDS);
    }
    let ids = mailbox
        .search(&format!("{QUERY} after:{}", progress.after))
        .await?;
    let new: Vec<String> = ids
        .into_iter()
        .filter(|id| !progress.sent.contains(id))
        .collect();
    let mut sent = 0;
    let mut stopped = None;
    for id in new {
        let delivered = match mailbox.read(&id).await {
            Ok(email) => inbox.deliver(&email, &id).await,
            Err(e) => Err(e),
        };
        match delivered {
            Ok(()) => sent += 1,
            Err(PortError::Failed(e)) => log::warn!("gmail: skipped a message ({e})"),
            Err(e) => {
                stopped = Some(e);
                break;
            }
        }
        progress.sent.push(id);
        tokio::time::sleep(READ_SPACING).await;
    }
    let excess = progress.sent.len().saturating_sub(SENT_KEPT);
    progress.sent.drain(..excess);
    match stopped {
        Some(e) => Err(e),
        None => {
            progress.after = progress.after.max(now.saturating_sub(OVERLAP_SECONDS));
            Ok(sent)
        }
    }
}
