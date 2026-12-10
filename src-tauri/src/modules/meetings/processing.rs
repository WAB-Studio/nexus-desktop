//! What happens in `Processing`, once per group of meetings held at the same time: each channel is
//! transcribed once (RF-30), the user's lines are placed in the right meeting (RF-29), Claude
//! summarizes, and the note goes to Nodex through the outbox (RF-32), so it passes Nodex's
//! privacy check and its id makes a resend harmless. Every step is saved, so a retry resumes; a Nodex
//! that doesn't answer is retried with the rest of the group (a background job, RF-39).

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{PoisonError, RwLock};

use super::archive;
use super::attribution::{self, Meeting};
use super::manifest::Manifest;
use super::note;
use super::recorder::Channel;
use super::summary;
use super::transcript::{self, disk};
use crate::core::command::Command;
use crate::core::outbox::Outbox;
use crate::core::registry::ModuleRegistry;
use crate::ports::PortError;
use crate::ports::extractor::Extractor;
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
    /// Where every meeting's folder is, to reuse their #tags.
    pub root: &'a Path,
}

/// `Unavailable` (no key, no internet, no Claude, Nodex not answering) means try the whole group again later.
pub async fn process(jobs: &[Job], ports: &Ports<'_>) -> Result<(), PortError> {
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
    let tags = archive::tags(ports.root);
    for (i, job) in jobs.iter().enumerate() {
        // Saved in an earlier try: only its note may still be waiting for Nodex.
        let summary = match summary::read(&job.dir) {
            Some(summary) => summary,
            None => {
                let others: Vec<Meeting> = (0..meetings.len())
                    .filter(|&j| j != i)
                    .map(|j| meetings[j].clone())
                    .collect();
                let lines = attribution::lines(&meetings[i], &others, ports.extractor).await?;
                let text = transcript::render(&lines);
                fs::write(job.dir.join(transcript::FILE), text).map_err(disk)?;
                let summary = summary::summarize(&lines, &tags, ports.extractor).await?;
                summary::save(&job.dir, &summary)?;
                summary
            }
        };
        send(note::command(&job.manifest, &job.dir, &summary), ports).await?;
    }
    Ok(())
}

/// A note Nodex's checks refuse, or with Nodex off, isn't written: the meeting is still ready and
/// its transcript stays on the PC. Only a Nodex that doesn't answer is an error, to try again later.
/// Logs never carry the note's text (RNF-11).
async fn send(command: Command, ports: &Ports<'_>) -> Result<(), PortError> {
    let checked = ports
        .registry
        .read()
        .unwrap_or_else(PoisonError::into_inner)
        .card(command.clone().into())
        .is_ok();
    if !checked {
        log::warn!("meeting {}: Nodex refused its note", command.id);
        return Ok(());
    }
    match ports.outbox.confirm(&command).await {
        Err(unavailable @ PortError::Unavailable(_)) => Err(unavailable),
        Err(_) => {
            log::warn!("meeting {}: Nodex rejected its note", command.id);
            Ok(())
        }
        Ok(()) => Ok(()),
    }
}
