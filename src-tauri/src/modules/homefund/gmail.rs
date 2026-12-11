//! RF-14: the uploader's Gmail reader (`timelog-sync`, `aw_client/gmail_inbox.py`), for every connected account.
//! Every round it searches each account's receipts since its last read and sends each new message to HomeFund's
//! Inbox once, even when the same receipt reached two of the accounts.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::adapters::homefund_email::EmailWebhook;
use crate::core::background::JobError;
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

/// What was already read, kept in a local file: no message content, only ids. Accounts no longer connected are
/// dropped, so one removed and added again never backfills.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Progress {
    accounts: BTreeMap<String, Mark>,
    /// The ids sent to the Inbox from any account (`Message-ID`, or Gmail's own id when a message has none).
    delivered: Vec<String>,
}

/// One account's place.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Mark {
    /// Unix seconds; a new account starts at the moment it is first read and never backfills.
    after: u64,
    /// Gmail ids already read in this mailbox.
    sent: Vec<String>,
    /// Unix seconds of the last clean round.
    #[serde(default)]
    pub read_at: Option<u64>,
    /// The last round's error code (`JobError`), until a clean one: `sign_in_required` asks to reconnect.
    #[serde(default)]
    pub error: Option<String>,
}

/// The file as 0.1.18 and before wrote it: one account's mark.
#[derive(Deserialize)]
#[serde(untagged)]
enum Saved {
    Accounts(Progress),
    Single(Mark),
}

impl Progress {
    /// `first`: the first connected account, which owns a mark saved before several accounts (the secrets
    /// migration puts the old account first).
    pub fn load(path: &Path, first: Option<&str>) -> Option<Self> {
        match serde_json::from_slice(&fs::read(path).ok()?).ok()? {
            Saved::Accounts(progress) => Some(progress),
            Saved::Single(mark) => Some(Self {
                accounts: first.map(|a| (a.to_string(), mark)).into_iter().collect(),
                delivered: Vec::new(),
            }),
        }
    }

    /// Through a temp file, so a crash never leaves half a list.
    pub fn save(&self, path: &Path) -> io::Result<()> {
        let temp = path.with_extension("tmp");
        fs::write(&temp, serde_json::to_vec(self)?)?;
        fs::rename(temp, path)
    }

    pub fn mark(&self, address: &str) -> Option<&Mark> {
        self.accounts.get(address)
    }
}

/// One round over every account, each with the same query: returns how many HomeFund took. An account that fails
/// (its access revoked, Google not answering) keeps its error on its mark and doesn't stop the others; the round
/// returns the first error after trying them all. The caller saves `progress` whatever the result.
pub async fn forward_all(
    mailboxes: &[(&str, &dyn Mailbox)],
    inbox: &EmailWebhook,
    progress: &mut Progress,
    now: u64,
) -> Result<usize, PortError> {
    progress
        .accounts
        .retain(|address, _| mailboxes.iter().any(|(a, _)| *a == address.as_str()));
    let (mut sent, mut first_error) = (0, None);
    for (address, mailbox) in mailboxes {
        let mark = progress
            .accounts
            .entry(address.to_string())
            .or_insert_with(|| Mark {
                after: now,
                sent: Vec::new(),
                read_at: None,
                error: None,
            });
        match forward_new(*mailbox, inbox, mark, &mut progress.delivered, now).await {
            Ok(count) => {
                sent += count;
                mark.read_at = Some(now);
                mark.error = None;
            }
            Err(e) => {
                mark.error = Some(JobError::from(&e).code.to_string());
                first_error.get_or_insert(e);
            }
        }
    }
    let excess = progress.delivered.len().saturating_sub(SENT_KEPT);
    progress.delivered.drain(..excess);
    first_error.map_or(Ok(sent), Err)
}

/// One account's round. A message HomeFund will never take (422) counts as read; anything that should be retried
/// stops the round and keeps `after` where it was.
async fn forward_new(
    mailbox: &dyn Mailbox,
    inbox: &EmailWebhook,
    progress: &mut Mark,
    delivered: &mut Vec<String>,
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
        let result = match mailbox.read(&id).await {
            Ok(email) => {
                // HomeFund also drops a second delivery with the same `external_ref`.
                let key = email.message_id.clone().unwrap_or_else(|| id.clone());
                if delivered.contains(&key) {
                    Ok(false)
                } else {
                    inbox.deliver(&email, &key).await.map(|()| {
                        delivered.push(key);
                        true
                    })
                }
            }
            Err(e) => Err(e),
        };
        match result {
            Ok(fresh) => sent += usize::from(fresh),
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
