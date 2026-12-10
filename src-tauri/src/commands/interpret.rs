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
use crate::modules::homefund::{self, budget::BudgetWarning};
use crate::modules::nodex;
use crate::ports::PortError;
use crate::testing::TestMcp;

/// Mirrors the bar's `MAX_PHRASE`.
const MAX_PHRASE: usize = 4000;

/// RF-02, RF-03, RF-04, RF-05, RF-38. The bar shows that Claude is thinking until this returns (RNF-04). Without
/// internet or Claude it answers `unavailable` and nothing is saved: the bar keeps the phrase to try again.
/// `previous`: the phrase and text answer just before, while the bar stayed open (RF-03). `as_secret`: the person
/// pressed "Save as a secret" on Nodex's refusal (RNF-09).
#[tauri::command]
pub async fn interpret(
    interpreter: State<'_, ClaudeInterpreter>,
    app: AppHandle,
    text: String,
    previous: Option<Exchange>,
    current: Option<Draft>,
    module: Option<String>,
    as_secret: Option<bool>,
) -> Result<BarReply, ProposeError> {
    // Read from `app`, not taken as one more argument: the command already has the bar's six.
    let registry = app.state::<Registry>();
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
    let phrase = match previous {
        Some(previous) => previous.follow_up(&text),
        None => text,
    };
    let phrase = match as_secret {
        Some(true) => format!(
            "{phrase}
{}",
            nodex::AS_SECRET
        ),
        _ => phrase,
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

/// RF-44: an expense card's budget warning, read-only; nothing when HomeFund can't say (a warning never blocks).
#[tauri::command]
pub async fn budget_warning(
    outbox: State<'_, Arc<Outbox>>,
    draft: Draft,
) -> Result<Option<BudgetWarning>, ()> {
    if draft.command.module != homefund::ID {
        return Ok(None);
    }
    let Some(connector) = outbox.connector(homefund::ID) else {
        return Ok(None);
    };
    Ok(homefund::budget::check(connector.as_ref(), &draft)
        .await
        .unwrap_or_else(|e| {
            log::debug!("budget warning: {e}");
            None
        }))
}
