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
use super::model::{ME, Transcription, Turn};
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
use crate::ports::transcription::{Transcriber, Utterance};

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
    /// RF-30: what the person chose per meeting when approving it, over `summarise`.
    pub chosen: Vec<(Uuid, bool)>,
    /// MT's "Suggest labels".
    pub suggest_labels: bool,
    /// "Sync to Nodex" (RF-32): `false` keeps the meeting on the PC, no note written or queued.
    pub nodex: bool,
}

/// The group's meetings that may be worked on now, and the rest. While a test run is on (`test_run`), Deepgram and
/// Nodex point to the fakes: only the run's own recordings go on, and the person's wait until it ends, as a meeting
/// held at the same time as a test recording once was sent to the fake Deepgram. Outside a run the rest are the
/// run's leftovers, never processed.
pub fn admitted(jobs: Vec<Job>, test_run: bool) -> (Vec<Job>, Vec<Job>) {
    jobs.into_iter()
        .partition(|job| crate::testing::recorded(&job.manifest) == test_run)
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
        let id = job.manifest.id;
        let language = job.manifest.language.as_deref();
        // RF-67: each transcription's start and end; a failure reaches the log through the processing loop.
        log::info!("meeting {id}: transcription started");
        let started = std::time::Instant::now();
        let app = transcript::heard(&job.dir, Channel::App, ports.transcriber, language).await?;
        let mic = transcript::heard(&job.dir, Channel::Mic, ports.transcriber, language).await?;
        log::info!(
            "meeting {id}: transcribed in {} ms",
            started.elapsed().as_millis()
        );
        heard.push((app, mic));
    }
    // RF-29: the whole group is attributed at once, so the verdicts can be reconciled. Its members already
    // transcribed are only read, and after a restart those already summarised come back from their folders.
    let settled = settled(jobs, store);
    let mut meetings = Vec::with_capacity(jobs.len() + settled.len());
    for (job, (app, mic)) in jobs.iter().zip(&heard) {
        let id = job.manifest.id;
        meetings.push(Meeting {
            manifest: &job.manifest,
            dir: &job.dir,
            app,
            mic,
            kept: store
                .is_transcribed(id)?
                .then(|| kept(store, id))
                .transpose()?,
        });
    }
    for (dir, manifest, app, mic) in &settled {
        meetings.push(Meeting {
            manifest,
            dir,
            app,
            mic,
            kept: Some(kept(store, manifest.id)?),
        });
    }
    let attributed = attribution::group(&meetings, ports.extractor).await?;
    for (job, lines) in jobs.iter().zip(attributed) {
        if let Some(lines) = lines {
            store.save_transcription(job.manifest.id, &transcription(job, &lines)?)?;
        }
    }
    let labels = store.label_paths()?;
    for job in jobs {
        let id = job.manifest.id;
        // Saved in an earlier try: only its note may still be waiting for Nodex.
        if !store.is_summarised(id)? {
            let turns = store.turns(id)?;
            // Nothing was heard on either channel: no summary or note, and Claude isn't paid to invent one.
            if turns.is_empty() {
                log::info!("meeting {id}: nothing was heard, so nothing is summarised");
                continue;
            }
            let chosen = ports.chosen.iter().find(|(m, _)| *m == id).map(|&(_, s)| s);
            if !chosen.unwrap_or(ports.summarise) {
                log::info!(
                    "meeting {id}: transcribed only, as {}",
                    if chosen.is_some() {
                        "approved"
                    } else {
                        "Meetings settings say"
                    }
                );
                continue;
            }
            let labels = ports.suggest_labels.then_some(labels.as_slice());
            log::info!("meeting {id}: summary started, {} turns", turns.len());
            match summary::extract_checked(&turns, labels, ports.extractor).await? {
                (run, Ok(extraction)) => {
                    log::info!("meeting {id}: summarised");
                    store.save_extraction(id, &run, &extraction)?
                }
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
        if !ports.nodex {
            log::info!("meeting {id}: not sent to Nodex, as Meetings settings say");
            // A note left waiting from an earlier try goes neither: it is never sent later.
            store.note_waits(id, false)?;
            continue;
        }
        // RF-65: a note in Nodex's trash or gone from it is never written again by itself.
        if store.note_removed(id)?.is_some() {
            log::info!("meeting {id}: its note was removed from Nodex, so it isn't sent");
            continue;
        }
        let mut meeting = store
            .detail(id)?
            .ok_or_else(|| PortError::Failed(format!("meeting {id} is not in the store")))?;
        corrections::correct_detail(&mut meeting, &ports.library.corrections()?);
        send(id, note::command(&job.manifest, &meeting), ports).await?;
    }
    Ok(())
}

/// The group's other recordings already transcribed: overlapping one of its meetings, with what Deepgram heard.
fn settled(
    jobs: &[Job],
    store: &dyn MeetingStore,
) -> Vec<(PathBuf, Manifest, Vec<Utterance>, Vec<Utterance>)> {
    let Some(root) = jobs.first().and_then(|job| job.dir.parent()) else {
        return Vec::new();
    };
    let end = |m: &Manifest| m.ended_at_ms.unwrap_or(u64::MAX);
    let overlap = |a: &Manifest, b: &Manifest| a.started_at_ms < end(b) && b.started_at_ms < end(a);
    manifest::all(root)
        .into_iter()
        .filter(|(_, m)| {
            !jobs.iter().any(|job| job.manifest.id == m.id)
                && jobs.iter().any(|job| overlap(&job.manifest, m))
                && store.is_transcribed(m.id).unwrap_or(false)
        })
        .map(|(dir, m)| {
            let app = transcript::cached(&dir, Channel::App).unwrap_or_default();
            let mic = transcript::cached(&dir, Channel::Mic).unwrap_or_default();
            (dir, m, app, mic)
        })
        .collect()
}

/// The user's lines a transcribed meeting kept.
fn kept(store: &dyn MeetingStore, id: Uuid) -> Result<Vec<(u64, u64)>, PortError> {
    Ok(store
        .turns(id)?
        .into_iter()
        .filter(|turn| turn.speaker_label == ME)
        .map(|turn| (turn.start_ms, turn.end_ms))
        .collect())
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
/// Logs never carry the note's text (RNF-11). `true` when Nodex wrote it now.
pub(super) async fn send(
    id: Uuid,
    mut command: Command,
    ports: &Ports<'_>,
) -> Result<bool, PortError> {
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
        return Ok(false);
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
        Ok(None) => return Ok(false),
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
    Ok(error.is_none())
}
