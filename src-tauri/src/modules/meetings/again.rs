//! Meeting Transcriber's "Summarise again": Claude reads the transcript as it stands now and its answer is a
//! new extraction run, shown over the earlier ones, which stay to be chosen again. And "Transcribe again": a new
//! Deepgram run over the kept audio, which the person approved paying for; its turns replace the old ones and
//! the summary shown stays, older than the transcript, until it is summarised again.

use std::path::Path;

use uuid::Uuid;

use super::follow_ups;
use super::manifest;
use super::processing::{self, Job};
use super::recorder::Channel;
use super::summary;
use super::transcript::{self, disk};
use crate::ports::PortError;
use crate::ports::extractor::Extractor;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::transcription::Transcriber;

/// `dir`: the meeting's folder. Both answers are kept only once both came, so a failure halfway changes nothing.
/// The meetings held at the same time aren't looked at again: no line is marked doubtful (RF-29).
pub async fn transcribe(
    dir: &Path,
    store: &dyn MeetingStore,
    transcriber: &dyn Transcriber,
) -> Result<(), PortError> {
    let manifest = manifest::read(dir).map_err(disk)?;
    let language = manifest.language.as_deref();
    let app = transcript::transcribe(dir, Channel::App, transcriber, language).await?;
    let mic = transcript::transcribe(dir, Channel::Mic, transcriber, language).await?;
    if app.is_none() && mic.is_none() {
        return Err(PortError::Failed(format!(
            "meeting {} has no audio to transcribe",
            manifest.id
        )));
    }
    let (app, mic) = (app.unwrap_or_default(), mic.unwrap_or_default());
    transcript::keep(dir, Channel::App, &app)?;
    transcript::keep(dir, Channel::Mic, &mic)?;
    let lines = transcript::lines(&app, &mic);
    let job = Job {
        dir: dir.to_path_buf(),
        manifest: manifest.clone(),
    };
    store.save_transcription(manifest.id, &processing::transcription(&job, &lines)?)
}

/// `false`: Claude's answer was refused and kept as such; the summary shown stays. `suggest_labels`: MT's switch.
pub async fn summarise(
    id: Uuid,
    store: &dyn MeetingStore,
    extractor: &dyn Extractor,
    suggest_labels: bool,
) -> Result<bool, PortError> {
    let turns = store.turns(id)?;
    if turns.is_empty() {
        return Err(PortError::Failed(format!("meeting {id} has no transcript")));
    }
    let labels = store.label_paths()?;
    let labels = suggest_labels.then_some(labels.as_slice());
    match summary::extract_checked(&turns, labels, extractor).await? {
        (run, Ok(extraction)) => {
            // RF-45: only a meeting that never proposed (it was transcribed only) gets cards now.
            store.propose_follow_ups(id, &follow_ups::of(id, &extraction))?;
            store.save_extraction(id, &run, &extraction).map(|()| true)
        }
        (run, Err(e)) => {
            log::warn!("meeting {id}: its new summary was refused: {e}");
            store.refuse_extraction(id, &run, summary::NOT_THE_SCHEMA)?;
            Ok(false)
        }
    }
}
