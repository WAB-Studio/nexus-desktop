//! What happens in `Processing`, once per group of meetings held at the same time: each channel is
//! transcribed once (RF-30), the user's lines are placed in the right meeting (RF-29), Claude
//! summarizes, and the note goes to Nodex through the outbox (RF-32), so it passes Nodex's
//! privacy check and its id makes a resend harmless. Every step is saved in the meetings store, so a
//! retry resumes; a Nodex that doesn't answer is retried with the rest of the group (a background job,
//! RF-39).

use std::path::PathBuf;
use std::sync::{PoisonError, RwLock};

use uuid::Uuid;

use super::artifacts;
use super::attribution::{self, Meeting};
use super::corrections;
use super::manifest::{self, Manifest};
use super::model::{Transcription, Turn};
use super::note;
use super::recorder::Channel;
use super::summary;
use super::sync::NoteSent;
use super::transcript::{self, Line, disk};
use crate::adapters::deepgram;
use crate::core::command::Command;
use crate::core::outbox::Outbox;
use crate::core::registry::ModuleRegistry;
use crate::ports::PortError;
use crate::ports::extractor::Extractor;
use crate::ports::meeting_library::MeetingLibrary;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::transcription::Transcriber;

/// A recorded meeting waiting to be processed.
#[derive(Debug, Clone)]
pub struct Job {
    pub dir: PathBuf,
    pub manifest: Manifest,
}

pub struct Ports<'a> {
    pub transcriber: &'a dyn Transcriber,
    pub extractor: &'a dyn Extractor,
    pub registry: &'a RwLock<ModuleRegistry>,
    pub outbox: &'a Outbox,
    pub store: &'a dyn MeetingStore,
    /// The corrections, applied to the note as the meeting shows them (R4-11).
    pub library: &'a dyn MeetingLibrary,
    /// `false`: MT's "Transcribe only", no summary and no note.
    pub summarise: bool,
    /// MT's "Suggest labels".
    pub suggest_labels: bool,
}

/// `Unavailable` (no key, no internet, no Claude, Nodex not answering) means try the whole group again later.
pub async fn process(jobs: &[Job], ports: &Ports<'_>) -> Result<(), PortError> {
    let store = ports.store;
    for job in jobs {
        // A recording made before the store, or kept after a cut, gets its row here.
        let m = &job.manifest;
        store.begin(&manifest::new_meeting(m))?;
        // Pauses left out, as the recording said when it stopped (R3-02).
        if m.ended_at_ms.is_some() {
            store.end(m.id, manifest::length(m))?;
        }
    }
    let mut heard = Vec::with_capacity(jobs.len());
    for job in jobs {
        let language = job.manifest.language.as_deref();
        let app = transcript::heard(&job.dir, Channel::App, ports.transcriber, language).await?;
        let mic = transcript::heard(&job.dir, Channel::Mic, ports.transcriber, language).await?;
        heard.push((app, mic));
    }
    let meetings: Vec<Meeting> = jobs
        .iter()
        .zip(&heard)
        .map(|(job, (app, mic))| Meeting {
            manifest: &job.manifest,
            app,
            mic,
        })
        .collect();
    let labels = store.label_paths()?;
    for (i, job) in jobs.iter().enumerate() {
        let id = job.manifest.id;
        // Saved in an earlier try: only its note may still be waiting for Nodex.
        if !store.is_summarised(id)? {
            if !store.is_transcribed(id)? {
                let others: Vec<Meeting> = (0..meetings.len())
                    .filter(|&j| j != i)
                    .map(|j| meetings[j].clone())
                    .collect();
                let lines = attribution::lines(&meetings[i], &others, ports.extractor).await?;
                store.save_transcription(id, &transcription(job, &lines)?)?;
            }
            let turns = store.turns(id)?;
            // Nothing was heard on either channel: no summary or note, and Claude isn't paid to invent one.
            if turns.is_empty() {
                log::info!("meeting {id}: nothing was heard, so nothing is summarised");
                continue;
            }
            if !ports.summarise {
                log::info!("meeting {id}: transcribed only, as Settings › Meetings says");
                continue;
            }
            let labels = ports.suggest_labels.then_some(labels.as_slice());
            match summary::extract_checked(&turns, labels, ports.extractor).await? {
                (run, Ok(extraction)) => store.save_extraction(id, &run, &extraction)?,
                // Kept refused, so the failed meeting says why; Retry asks Claude again.
                (run, Err(e)) => {
                    store.refuse_extraction(id, &run, summary::NOT_THE_SCHEMA)?;
                    return Err(PortError::Failed(format!(
                        "meeting {id}: its summary was refused: {}",
                        summary::shape_error(&e)
                    )));
                }
            }
        }
        let mut meeting = store
            .detail(id)?
            .ok_or_else(|| PortError::Failed(format!("meeting {id} is not in the store")))?;
        corrections::correct_detail(&mut meeting, &ports.library.corrections()?);
        send(id, note::command(&job.manifest, &meeting), ports).await?;
    }
    Ok(())
}

/// The turns, numbered, with the files they come from. RF-29: a doubtful line keeps `confidence` 0.
pub(super) fn transcription(job: &Job, lines: &[Line]) -> Result<Transcription, PortError> {
    let artifacts = artifacts::of(&job.dir).map_err(disk)?;
    let turns = lines
        .iter()
        .enumerate()
        .map(|(ordinal, l)| Turn {
            ordinal: ordinal as u32,
            channel: Some(l.channel),
            speaker_label: l.speaker.clone(),
            start_ms: l.start_ms,
            end_ms: l.end_ms,
            text: l.text.clone(),
            confidence: l.doubtful.then_some(0.0),
        })
        .collect();
    Ok(Transcription {
        language: job
            .manifest
            .language
            .clone()
            .unwrap_or_else(|| "multi".into()),
        model: deepgram::MODEL.into(),
        audio_sha256: artifacts::audio_sha256(&artifacts),
        artifacts,
        turns,
    })
}

/// A note Nodex's checks refuse, or with Nodex off, isn't written: the meeting is still ready and
/// its transcript stays on the PC. Only a Nodex that doesn't answer is an error, to try again later.
/// Logs never carry the note's text (RNF-11).
pub(super) async fn send(
    id: Uuid,
    mut command: Command,
    ports: &Ports<'_>,
) -> Result<(), PortError> {
    if let Some(meeting) = ports.store.detail(id)? {
        let started = meeting.listed.started_at_ms;
        note::unique(&mut command, started, |title| {
            ports.store.note_title_taken(id, title)
        })?;
    }
    let checked = ports
        .registry
        .read()
        .unwrap_or_else(PoisonError::into_inner)
        .card(command.clone().into())
        .is_ok();
    if !checked {
        log::warn!("meeting {id}: Nodex refused its note");
        return Ok(());
    }
    let title = command.payload["title"]
        .as_str()
        .unwrap_or_default()
        .to_string();
    let (answer, error) = match ports.outbox.confirm_answer(&command).await {
        // The summary is saved, so after a restart the meeting is no longer processed: the note waits for Nodex in
        // the background (`note_wait`) as well, or it would never be sent.
        Err(unavailable @ (PortError::Unavailable(_) | PortError::SignInRequired(_))) => {
            if let Err(e) = ports.store.note_waits(id, true) {
                log::warn!("meeting {id}: its note not marked waiting: {e}");
            }
            return Err(unavailable);
        }
        Err(e) => {
            log::warn!("meeting {id}: Nodex rejected its note");
            (None, Some(e.to_string()))
        }
        // Sent before (its id is the meeting's): this body never reached Nodex, so the note's state stays as it is.
        Ok(None) => return Ok(()),
        Ok(answer) => (answer, None),
    };
    // The note's state is bookkeeping: failing to write it never undoes a sent note. Edits go to the id Nodex
    // answered with (R4-10).
    let sent = NoteSent {
        title: &title,
        note_id: answer.as_ref().and_then(|a| a["id"].as_str()),
        body: command.payload["body"].as_str(),
        error: error.as_deref(),
    };
    if let Err(e) = ports.store.note_sent(id, &sent) {
        log::warn!("meeting {id}: its note's state not saved: {e}");
    }
    Ok(())
}
