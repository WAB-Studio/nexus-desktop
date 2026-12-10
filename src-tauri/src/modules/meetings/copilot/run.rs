//! The copilot inside the app (RF-44): fed by the live captions' stream, it keeps each meeting's board, sends every
//! change to the view on `LIVE_CHANGED`, asks Claude about the lines that pass the gate, and keeps Claude warm
//! while a meeting records.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

use super::assist::{self, TRANSCRIPT_CHARS};
use super::board::{Answer, Board, Change, Live, LiveEvent, Speaker};
use super::gate::{self, Cooldown};
use crate::adapters::claude::ClaudeInterpreter;
use crate::modules::meetings::runtime::lock;
use crate::ports::PortError;
use crate::ports::meeting_directory::MeetingDirectory;
use crate::settings::SettingsState;

/// Event with one change of one meeting's live view (`board::LiveEvent`).
pub const LIVE_CHANGED: &str = "meeting-live";
/// Under the sidecar's idle stop (5 min), so the first question of a quiet stretch still finds Claude up.
const WARM_EVERY: Duration = Duration::from_secs(4 * 60);

#[derive(Default)]
pub struct Copilot {
    board: Board,
    cooldowns: HashMap<Uuid, Cooldown>,
    next_answer: u32,
}

pub type CopilotState = Mutex<Copilot>;

/// A recording began: its board, and Claude warmed for as long as it records.
pub fn open(app: &AppHandle, meeting: Uuid) {
    lock(&app.state::<CopilotState>()).board.open(meeting);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        while lock(&app.state::<CopilotState>())
            .board
            .get(meeting)
            .is_some()
        {
            if let Some(claude) = app.try_state::<ClaudeInterpreter>() {
                crate::ports::assistant::Assistant::warm(claude.inner()).await;
            }
            tokio::time::sleep(WARM_EVERY).await;
        }
    });
}

pub fn close(app: &AppHandle, meeting: Uuid) {
    let state = app.state::<CopilotState>();
    let mut copilot = lock(&state);
    copilot.board.close(meeting);
    copilot.cooldowns.remove(&meeting);
}

pub fn live(app: &AppHandle, meeting: Uuid) -> Option<Live> {
    lock(&app.state::<CopilotState>())
        .board
        .get(meeting)
        .cloned()
}

/// What Deepgram heard on one channel; a finished line of the others' that may ask me something goes to Claude.
pub fn heard(
    app: &AppHandle,
    meeting: Uuid,
    speaker: Speaker,
    text: &str,
    is_final: bool,
    at_ms: u64,
) {
    let event = lock(&app.state::<CopilotState>())
        .board
        .heard(meeting, speaker, text, is_final, at_ms);
    let Some(event) = event else {
        return;
    };
    emit(app, Some(event.clone()));
    if let Change::Line { line } = event.change
        && line.speaker == Speaker::Others
    {
        let me = my_name(app);
        if gate::may_ask_me(&line.text, me.as_deref()) {
            let app = app.clone();
            tauri::async_runtime::spawn(question(app, meeting, line.seq, line.text, me));
        }
    }
}

/// My own question about the meeting; its answer streams on `LIVE_CHANGED`. The answer's id.
pub fn ask(app: &AppHandle, meeting: Uuid, question: String) -> Result<u32, PortError> {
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
/// `CHIME_GAP`, if Settings › Meetings lets it) and the suggested answer streams under it.
async fn question(app: AppHandle, meeting: Uuid, seq: u32, text: String, me: Option<String>) {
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

async fn stream(app: &AppHandle, meeting: Uuid, mut answer: Answer, prompt: &str, may_skip: bool) {
    let Some(claude) = app.try_state::<ClaudeInterpreter>() else {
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
    let result = assist::answer(claude.inner(), prompt, may_skip, &mut shown).await;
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

fn alert(app: &AppHandle, meeting: Uuid, seq: u32) {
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

fn show(app: &AppHandle, meeting: Uuid, answer: &Answer) {
    let event = lock(&app.state::<CopilotState>())
        .board
        .answer(meeting, answer.clone());
    emit(app, event);
}

fn emit(app: &AppHandle, event: Option<LiveEvent>) {
    if let Some(event) = event {
        let _ = app.emit(LIVE_CHANGED, event);
    }
}

/// Settings › Meetings › Your name.
fn my_name(app: &AppHandle) -> Option<String> {
    let directory = app.try_state::<Arc<dyn MeetingDirectory>>()?;
    let people = directory.people().ok()?;
    people.into_iter().find(|p| p.me).map(|p| p.name)
}
