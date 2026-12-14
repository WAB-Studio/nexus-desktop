use std::sync::Arc;
use std::time::Instant;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

use super::modules::Registry;
use crate::adapters::claude::ClaudeInterpreter;
use crate::adapters::session::Session;
use crate::core::card_check::{CardProblems, CardState};
use crate::core::command::Draft;
use crate::core::options::{FieldOption, field_options};
use crate::core::outbox::Outbox;
use crate::core::propose::{BarReply, Exchange, ProposeError, propose};
use crate::core::registry::CommandError;
use crate::modules::nodex;
use crate::ports::{Image, PortError};
use crate::testing::TestMcp;

/// Mirrors the bar's `MAX_PHRASE`.
const MAX_PHRASE: usize = 4000;
/// RF-49: what the bar sends; it scales a bigger image down first. Base64 of about 5 MB.
const IMAGE_TYPES: &[&str] = &["image/png", "image/jpeg", "image/webp", "application/pdf"];
const MAX_IMAGE_BASE64: usize = 5 * 1024 * 1024 * 4 / 3 + 4;

/// RF-02, RF-03, RF-04, RF-05, RF-38. The bar shows that Claude is thinking until this returns (RNF-04). Without
/// internet or Claude it answers `unavailable` and nothing is saved: the bar keeps the phrase to try again.
/// `previous`: the phrase and text answer just before, while the bar stayed open (RF-03). `as_secret`: the person
/// pressed "Save as a secret" on Nodex's refusal (RNF-09). `on_text` gets a question's answer as Claude writes it
/// (RF-05); it never goes to the log (RNF-11). `image`: a receipt's photo pasted or dropped with the phrase (RF-49),
/// never written to disk or logged (RNF-11). `pasted`: a long text pasted with the phrase (RF-49), read in full with
/// it, never logged either.
#[tauri::command]
// The bar's arguments are the IPC contract; grouping them in a struct would only rename them.
#[allow(clippy::too_many_arguments)]
pub async fn interpret(
    interpreter: State<'_, ClaudeInterpreter>,
    app: AppHandle,
    text: String,
    previous: Option<Exchange>,
    current: Option<Draft>,
    module: Option<String>,
    as_secret: Option<bool>,
    on_text: Channel<String>,
    image: Option<Image>,
    pasted: Option<String>,
) -> Result<BarReply, ProposeError> {
    // Read from `app`, not taken as one more argument: the command already has the bar's nine.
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
    if let Some(image) = &image {
        check_image(image)?;
    }
    let text = match &pasted {
        Some(pasted) => crate::core::pasted::block(&text, pasted)?,
        None => text,
    };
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
    // A bar closed meanwhile can't take the piece: the final reply is dropped the same way.
    let piece = |text: &str| {
        let _ = on_text.send(text.to_string());
    };
    // RF-67: the request's shape, never its phrase or Claude's answer.
    let started = Instant::now();
    log::info!(
        "interpret started: {} characters, image {}, card {}, module {}",
        phrase.chars().count(),
        image.is_some(),
        current.is_some(),
        module.as_deref().unwrap_or("any")
    );
    let reply = propose(
        &phrase,
        image.as_ref(),
        pasted.as_deref(),
        current,
        module.as_deref(),
        interpreter.inner(),
        &registry,
        &piece,
    )
    .await;
    // RF-57: a screen frame Claude didn't ask for is dropped with the request.
    crate::screen::release(&app, "the request ended");
    let ms = started.elapsed().as_millis();
    match &reply {
        Ok(BarReply::Card { card }) => log::info!(
            "interpret: card {}.{} in {ms} ms",
            card.command.module,
            card.command.action
        ),
        Ok(BarReply::Choices { modules }) => {
            log::info!(
                "interpret: {} modules to choose from in {ms} ms",
                modules.len()
            )
        }
        Ok(BarReply::Answer(_)) => log::info!("interpret: answered in {ms} ms"),
        Err(e) => log::warn!("interpret failed in {ms} ms: {}", reason(e)),
    }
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

/// A failure's kind for the log: an invalid command's detail can quote the phrase.
fn reason(error: &ProposeError) -> String {
    match error {
        ProposeError::Invalid(CommandError::Refused { code, .. }) => format!("refused: {code}"),
        ProposeError::Invalid(_) => "invalid command".to_string(),
        ProposeError::InterpreterFailed(_) => "interpreter failed".to_string(),
        e => e.to_string(),
    }
}

/// RF-05: Esc stops the answer being written; the bar no longer waits for it.
#[tauri::command(async)]
pub fn cancel_interpret(interpreter: State<'_, ClaudeInterpreter>) {
    log::info!("interpret cancelled");
    interpreter.cancel();
}

fn check_image(image: &Image) -> Result<(), ProposeError> {
    let refused = |code| {
        Err(ProposeError::Invalid(CommandError::Refused {
            code,
            detail: format!("{image:?}"),
        }))
    };
    if !IMAGE_TYPES.contains(&image.media_type.as_str()) {
        return refused("bar.errors.image_type");
    }
    if image.data.len() > MAX_IMAGE_BASE64 {
        return refused("bar.errors.image_too_big");
    }
    Ok(())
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

/// What keeps the card from being saved, after each change the person makes: the core decides, the card shows it.
#[tauri::command(async)]
pub fn card_problems(
    registry: State<'_, Registry>,
    card: CardState,
) -> Result<CardProblems, CommandError> {
    registry.read().unwrap().problems(&card)
}
