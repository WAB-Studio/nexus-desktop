//! Supabase Realtime (RF-15): one websocket speaking the Phoenix channel protocol (`vsn=1.0.0`), subscribed to a
//! table's inserts under the person's access token, so row-level security decides which rows arrive. There is no
//! mature Rust client, and the part used here is small: join, heartbeat, new token, inserts.

use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::Message;

use super::SupabaseAuth;
use crate::ports::PortError;

const TOPIC: &str = "realtime:nexus";
const JOIN_REF: &str = "1";
/// The server drops a socket without a heartbeat for 60 s.
const HEARTBEAT: Duration = Duration::from_secs(25);
const FIRST_RETRY: Duration = Duration::from_secs(5);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_RETRY: Duration = Duration::from_secs(60);

/// The inserts of one table that pass `filter` (`column=eq.value`).
pub struct Subscription {
    pub schema: &'static str,
    pub table: &'static str,
    pub filter: &'static str,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Frame {
    /// Subscribed; anything inserted while disconnected was missed.
    Joined,
    /// The new row, with its columns in snake_case.
    Inserted(Value),
    /// The server ended the subscription (expired token, refused filter…).
    Closed(String),
}

/// Listens for as long as the app runs, reconnecting with backoff; signed out, it waits for a sign-in.
pub async fn listen(auth: &SupabaseAuth, subscription: &Subscription, mut on: impl FnMut(Frame)) {
    let mut delay = FIRST_RETRY;
    let mut tokens = auth.tokens();
    log::info!("realtime: listening started");
    loop {
        // Signed out: no failed tries (and log lines) every minute, and the sign-in connects at once.
        while tokens.borrow_and_update().is_none() {
            if tokens.changed().await.is_err() {
                return;
            }
            delay = FIRST_RETRY;
        }
        let started = tokio::time::Instant::now();
        if let Err(e) = connect(auth, subscription, &mut on).await {
            log::warn!("realtime: {e}");
        }
        // Only a socket that lasted resets the backoff, however it ended: one the server closes right after the join
        // would otherwise reconnect (and make the Inbox read HomeFund again) every 5 s for good, and one cut by the
        // network (a reset, no close) would otherwise leave each later cut a longer gap, up to a minute of
        // deliveries never notified.
        delay = match started.elapsed() > MAX_RETRY {
            true => FIRST_RETRY,
            false => (delay * 2).min(MAX_RETRY),
        };
        tokio::time::sleep(delay).await;
    }
}

/// `Ok` when a joined socket ends, so the next attempt comes soon.
async fn connect(
    auth: &SupabaseAuth,
    subscription: &Subscription,
    on: &mut impl FnMut(Frame),
) -> Result<(), PortError> {
    let mut token = auth.access_token().await?;
    let config = auth.config();
    let url = format!(
        "{}/realtime/v1/websocket?apikey={}&vsn=1.0.0",
        config.url.replacen("http", "ws", 1),
        config.publishable_key
    );
    // A handshake that never completes (a middlebox) would leave the Inbox without live updates until a restart.
    let (mut socket, _) = tokio::time::timeout(CONNECT_TIMEOUT, connect_async(url))
        .await
        .map_err(|_| PortError::Unavailable("connecting timed out".into()))?
        .map_err(unavailable)?;
    let join = json!({
        "topic": TOPIC,
        "event": "phx_join",
        "payload": {
            "config": {
                "broadcast": { "self": false },
                "presence": { "key": "" },
                "postgres_changes": [{
                    "event": "INSERT",
                    "schema": subscription.schema,
                    "table": subscription.table,
                    "filter": subscription.filter,
                }],
            },
            "access_token": token,
        },
        "ref": JOIN_REF,
        "join_ref": JOIN_REF,
    });
    socket.send(text(&join)).await.map_err(unavailable)?;

    let mut joined = false;
    let mut next_ref = 1u64;
    let mut heartbeat = tokio::time::interval(HEARTBEAT);
    heartbeat.tick().await;
    // The server answers every heartbeat. A socket silent for two of them is dead though no error came (the PC
    // slept, the network changed): it is replaced instead of leaving the Inbox without live updates for minutes.
    let mut heard = tokio::time::Instant::now();
    loop {
        tokio::select! {
            _ = heartbeat.tick() => {
                if heard.elapsed() > HEARTBEAT * 2 {
                    return Err(PortError::Unavailable("no answer to the heartbeats".into()));
                }
                next_ref += 1;
                let beat = json!({ "topic": "phoenix", "event": "heartbeat", "payload": {}, "ref": next_ref.to_string() });
                socket.send(text(&beat)).await.map_err(unavailable)?;
                // The session refreshes the token before it expires; the channel must get the new one or the
                // server closes it when the old one dies.
                let fresh = auth.access_token().await?;
                if fresh != token {
                    next_ref += 1;
                    let renew = json!({
                        "topic": TOPIC,
                        "event": "access_token",
                        "payload": { "access_token": fresh },
                        "ref": next_ref.to_string(),
                        "join_ref": JOIN_REF,
                    });
                    socket.send(text(&renew)).await.map_err(unavailable)?;
                    token = fresh;
                }
            }
            message = socket.next() => {
                let message = match message {
                    Some(message) => message.map_err(unavailable)?,
                    None if joined => return Ok(()),
                    None => return Err(PortError::Unavailable("socket closed".into())),
                };
                heard = tokio::time::Instant::now();
                let Message::Text(message) = message else { continue };
                match parse(&message) {
                    Some(Frame::Closed(reason)) if !joined => return Err(PortError::Unavailable(reason)),
                    Some(Frame::Closed(reason)) => {
                        log::warn!("realtime closed: {reason}");
                        return Ok(());
                    }
                    Some(frame) => {
                        joined |= frame == Frame::Joined;
                        on(frame);
                    }
                    None => {}
                }
            }
        }
    }
}

/// What a server message means for the subscription; `None` for the rest (heartbeat replies, presence…).
pub fn parse(message: &str) -> Option<Frame> {
    let message: Value = serde_json::from_str(message).ok()?;
    if message["topic"] != TOPIC {
        return None;
    }
    let payload = &message["payload"];
    let error = || {
        let reason = payload["message"]
            .as_str()
            .or(payload["response"]["reason"].as_str());
        Frame::Closed(reason.unwrap_or("closed").to_string())
    };
    match message["event"].as_str()? {
        "phx_reply" if message["ref"] == JOIN_REF => Some(if payload["status"] == "ok" {
            Frame::Joined
        } else {
            error()
        }),
        "system" if payload["status"] == "error" => Some(error()),
        "phx_error" | "phx_close" => Some(error()),
        "postgres_changes" if payload["data"]["type"] == "INSERT" => {
            Some(Frame::Inserted(payload["data"]["record"].clone()))
        }
        _ => None,
    }
}

fn text(message: &Value) -> Message {
    Message::text(message.to_string())
}

fn unavailable(e: impl ToString) -> PortError {
    PortError::Unavailable(e.to_string())
}
