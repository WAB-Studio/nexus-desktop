use std::sync::Arc;

use tauri::{AppHandle, Manager, State};

use super::modules::Registry;
use crate::adapters::claude::ClaudeInterpreter;
use crate::adapters::session::Session;
use crate::core::command::Draft;
use crate::core::options::{FieldOption, field_options};
use crate::core::outbox::Outbox;
use crate::core::propose::{BarReply, Exchange, ProposeError, propose};
use crate::core::registry::CommandError;
use crate::modules::nodex::privacy::{SecretKind, find_secret};
use crate::ports::PortError;
use crate::testing::TestMcp;

/// Mirrors the bar's `MAX_PHRASE`.
const MAX_PHRASE: usize = 4000;

/// RF-02, RF-03, RF-04, RF-05, RF-38. The bar shows that Claude is thinking until this returns (RNF-04). Without
/// internet or Claude it answers `unavailable` and nothing is saved: the bar keeps the phrase to try again.
/// `previous`: the phrase and text answer just before, while the bar stayed open (RF-03).
#[tauri::command]
pub async fn interpret(
    interpreter: State<'_, ClaudeInterpreter>,
    registry: State<'_, Registry>,
    app: AppHandle,
    text: String,
    previous: Option<Exchange>,
    current: Option<Draft>,
    module: Option<String>,
) -> Result<BarReply, ProposeError> {
    // RNF-05: signed out, nothing is interpreted; the bar says so and opens the sign-in.
    if !signed_in(&app.state::<Session>()) {
        return Err(ProposeError::SignInRequired);
    }
    // The bar takes at most this many; a longer phrase (an old bar, the test MCP) is refused, not sent.
    if text.chars().count() > MAX_PHRASE {
        return Err(ProposeError::Invalid(CommandError::Refused {
            code: "bar.errors.too_long",
            detail: format!("{} characters", text.chars().count()),
        }));
    }
    // RNF-09: a password, a card number or a key never reaches Claude either, whatever the module; Nodex's card
    // check stays. An account number may: HomeFund's phrases name them.
    if let Some(hit) = find_secret(&text).filter(|hit| hit.kind != SecretKind::Account) {
        return Err(ProposeError::Invalid(CommandError::Refused {
            code: "bar.errors.secret",
            detail: format!("line {}: {:?}", hit.line, hit.kind),
        }));
    }
    let phrase = match previous {
        Some(previous) => previous.follow_up(&text),
        None => text,
    };
    let reply = propose(
        &phrase,
        current,
        module.as_deref(),
        interpreter.inner(),
        &registry,
    )
    .await;
    if let Err(ProposeError::Unavailable(_)) = &reply {
        let test = app.state::<TestMcp>();
        if interpreter.offline() {
            test.notices.bar("offline");
            return Err(ProposeError::Offline);
        }
        test.notices.bar("claude_unavailable");
    }
    reply
}

/// An unreadable session counts as signed out.
fn signed_in(session: &Session) -> bool {
    session
        .supabase
        .status()
        .is_ok_and(|status| status.signed_in)
}

/// RF-03: Tab on a card's id field lists what it can be changed to.
#[tauri::command]
pub async fn card_options(
    registry: State<'_, Registry>,
    outbox: State<'_, Arc<Outbox>>,
    module: String,
    action: String,
    field: String,
) -> Result<Vec<FieldOption>, PortError> {
    let connector = outbox
        .connector(&module)
        .ok_or_else(|| PortError::Unavailable(format!("no connector for {module}")))?;
    field_options(&registry, connector.as_ref(), &action, &field).await
}
