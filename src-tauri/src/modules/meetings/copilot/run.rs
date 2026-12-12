//! The copilot inside the app (RF-44): fed by the live captions' stream, it keeps each meeting's board, sends every
//! change to the view on `LIVE_CHANGED`, asks Claude about the lines that pass the gate, and keeps Claude warm
//! while a meeting records. A test run gets the fake Claude (`testing::FAKE_ASSISTANT`), never the real one.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, Runtime};
use uuid::Uuid;

use super::assist::{self, TRANSCRIPT_CHARS};
use super::board::{Answer, Board, Change, Live, LiveEvent, Speaker};
use super::gate::{self, Cooldown};
use crate::adapters::claude::ClaudeInterpreter;
use crate::modules::meetings::runtime::lock;
use crate::ports::PortError;
use crate::ports::assistant::Assistant;
use crate::ports::meeting_directory::MeetingDirectory;
use crate::settings::SettingsState;
use crate::testing::{self, TestMcp};

/// Event with one change of one meeting's live view (`board::LiveEvent`).
pub const LIVE_CHANGED: &str = "meeting-live";
/// Under the sidecar's idle stop (5 min), so the first question of a quiet stretch still finds Claude up.
const WARM_EVERY: Duration = Duration::from_secs(4 * 60);

#[derive(Default)]
pub struct Copilot {
    board: Board,
    cooldowns: HashMap<Uuid, Cooldown>,
    /// Each meeting's last line sent to Claude as a question: as it grows, only what it adds is asked about.
    asked: HashMap<Uuid, u32>,
    next_answer: u32,
}

pub type CopilotState = Mutex<Copilot>;

/// A recording began: its board, and Claude warmed for as long as it records.
pub fn open<R: Runtime>(app: &AppHandle<R>, meeting: Uuid) {
    lock(&app.state::<CopilotState>()).board.open(meeting);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        while lock(&app.state::<CopilotState>())
            .board
            .get(meeting)
            .is_some()
        {
            if let Some(assistant) = assistant(&app) {
                assistant.warm().await;
            }
            tokio::time::sleep(WARM_EVERY).await;
        }
    });
}

pub fn close<R: Runtime>(app: &AppHandle<R>, meeting: Uuid) {
    let state = app.state::<CopilotState>();
    let mut copilot = lock(&state);
    copilot.board.close(meeting);
    copilot.cooldowns.remove(&meeting);
    copilot.asked.remove(&meeting);
}

pub fn live_meetings<R: Runtime>(app: &AppHandle<R>) -> Vec<Uuid> {
    lock(&app.state::<CopilotState>()).board.meetings()
}

pub fn live<R: Runtime>(app: &AppHandle<R>, meeting: Uuid) -> Option<Live> {
    lock(&app.state::<CopilotState>())
        .board
        .get(meeting)
        .cloned()
}

/// What Deepgram heard on one channel; a line of the others' that may ask me something goes to Claude. A line grows
/// with the voice's next finals: until it went to Claude the whole line is weighed, after that only what it adds.
#[allow(clippy::too_many_arguments)]
pub fn heard<R: Runtime>(
    app: &AppHandle<R>,
    meeting: Uuid,
    speaker: Speaker,
    voice: Option<u32>,
    text: &str,
    is_final: bool,
    at_ms: u64,
    end_ms: u64,
) {
    let state = app.state::<CopilotState>();
    let mut copilot = lock(&state);
    let Some(event) = copilot
        .board
        .heard(meeting, speaker, voice, text, is_final, at_ms, end_ms)
    else {
        return;
    };
    let weighed = match &event.change {
        Change::Line { line } if line.speaker == Speaker::Others => {
            let grown = copilot.asked.get(&meeting) == Some(&line.seq);
            Some((
                line.seq,
                if grown { text.trim() } else { &line.text }.to_string(),
            ))
        }
        _ => None,
    };
    drop(copilot);
    emit(app, Some(event));
    let Some((seq, text)) = weighed else {
        return;
    };
    let me = my_name(app);
    if gate::may_ask_me(&text, me.as_deref()) {
        lock(&state).asked.insert(meeting, seq);
        tauri::async_runtime::spawn(question(app.clone(), meeting, seq, text, me));
    }
}

/// My own question about the meeting; its answer streams on `LIVE_CHANGED`. The answer's id.
pub fn ask<R: Runtime>(
    app: &AppHandle<R>,
    meeting: Uuid,
    question: String,
) -> Result<u32, PortError> {
    let (transcript, id) = {
        let state = app.state::<CopilotState>();
        let mut copilot = lock(&state);
        if copilot.board.get(meeting).is_none() {
            return Err(PortError::Failed(
                "the meeting is no longer recording".into(),
            ));
        }
        copilot.next_answer += 1;
        (
            copilot.board.transcript(meeting, TRANSCRIPT_CHARS),
            copilot.next_answer,
        )
    };
    let prompt = assist::ask_prompt(&transcript, &question);
    let answer = Answer {
        id,
        line: None,
        question,
        text: String::new(),
        done: false,
        failed: false,
    };
    show(app, meeting, &answer);
    let app = app.clone();
    tauri::async_runtime::spawn(async move { stream(&app, meeting, answer, &prompt, false).await });
    Ok(id)
}

/// A line that may ask me something: if Claude confirms it, the line is marked, the meeting chimes (at most once per
/// `CHIME_GAP`, if Meetings settings lets it) and the suggested answer streams under it.
async fn question<R: Runtime>(
    app: AppHandle<R>,
    meeting: Uuid,
    seq: u32,
    text: String,
    me: Option<String>,
) {
    let (transcript, id) = {
        let state = app.state::<CopilotState>();
        let mut copilot = lock(&state);
        copilot.next_answer += 1;
        (
            copilot.board.transcript(meeting, TRANSCRIPT_CHARS),
            copilot.next_answer,
        )
    };
    let prompt = assist::question_prompt(&transcript, &text, me.as_deref().unwrap_or("Me"));
    let answer = Answer {
        id,
        line: Some(seq),
        question: text,
        text: String::new(),
        done: false,
        failed: false,
    };
    stream(&app, meeting, answer, &prompt, true).await;
}

async fn stream<R: Runtime>(
    app: &AppHandle<R>,
    meeting: Uuid,
    mut answer: Answer,
    prompt: &str,
    may_skip: bool,
) {
    let Some(assistant) = assistant(app) else {
        return;
    };
    let mut started = !may_skip;
    let mut shown = |so_far: &str| {
        if !started {
            started = true;
            alert(app, meeting, answer.line.unwrap_or_default());
        }
        answer.text = so_far.to_string();
        show(app, meeting, &answer);
    };
    let result = assist::answer(assistant, prompt, may_skip, &mut shown).await;
    match result {
        Ok(None) => return,
        Ok(Some(_)) => {}
        Err(e) => {
            log::info!("copilot: no answer: {e}");
            // A question that was never confirmed stays quiet.
            if !started {
                return;
            }
            answer.failed = true;
        }
    }
    answer.done = true;
    show(app, meeting, &answer);
}

/// Claude, or its fake while the test MCP runs.
fn assistant<R: Runtime>(app: &AppHandle<R>) -> Option<&dyn Assistant> {
    if app
        .try_state::<TestMcp>()
        .is_some_and(|test| test.testing())
    {
        return Some(&testing::FAKE_ASSISTANT);
    }
    let claude = app.try_state::<ClaudeInterpreter>()?;
    Some(claude.inner())
}

fn alert<R: Runtime>(app: &AppHandle<R>, meeting: Uuid, seq: u32) {
    let on = app.state::<SettingsState>().get().meetings.question_chime;
    let state = app.state::<CopilotState>();
    let mut copilot = lock(&state);
    let chime = on
        && copilot
            .cooldowns
            .entry(meeting)
            .or_default()
            .ring(Instant::now());
    let event = copilot.board.flag(meeting, seq, chime);
    drop(copilot);
    emit(app, event);
}

fn show<R: Runtime>(app: &AppHandle<R>, meeting: Uuid, answer: &Answer) {
    let event = lock(&app.state::<CopilotState>())
        .board
        .answer(meeting, answer.clone());
    emit(app, event);
}

fn emit<R: Runtime>(app: &AppHandle<R>, event: Option<LiveEvent>) {
    if let Some(event) = event {
        // An emit fails only while the app closes: nothing is left to tell.
        let _ = app.emit(LIVE_CHANGED, event);
    }
}

/// Meetings settings › General › Your name.
fn my_name<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    let directory = app.try_state::<Arc<dyn MeetingDirectory>>()?;
    let people = directory.people().ok()?;
    people.into_iter().find(|p| p.me).map(|p| p.name)
}
