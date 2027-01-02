//! The voices' files: which ones to have is the server's to say, out of studyAid's own catalog.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::adapters::download::{self, Remote, Running};
use crate::adapters::speaking::safe;
use crate::ports::PortError;

const SOURCE: &str = "https://huggingface.co/rhasspy/piper-voices/resolve/";
/// Before those that did not come are tried again by themselves.
const RETRY: Duration = Duration::from_secs(60 * 60);

/// A voice, as studyAid's catalog has it.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Voice {
    /// `en_US-joe-medium`.
    pub name: String,
    /// Of the voices' repository: a voice is trained again under the same name.
    pub revision: String,
    pub size: u64,
    pub sha256: String,
    /// Samples a second.
    pub rate: usize,
    /// In a file with several.
    pub speaker: Option<i64>,
    /// How much its sound varies, how slow it is and how much its rhythm varies.
    pub scales: [f32; 3],
}

impl Voice {
    fn file(&self) -> String {
        let of = self.sha256.get(..8).unwrap_or_default();
        format!("{}.{of}.onnx", self.name)
    }

    /// `None` for a name that is no voice's.
    fn remote(&self) -> Option<Remote<'_>> {
        let [locale, speaker, quality] = self.name.split('-').collect::<Vec<_>>()[..] else {
            return None;
        };
        let (language, _) = locale.split_once('_')?;
        let parts = [locale, speaker, quality, &self.revision, &self.sha256];
        parts.into_iter().all(safe).then(|| Remote {
            url: format!(
                "{SOURCE}{}/{language}/{locale}/{speaker}/{quality}/{}.onnx",
                self.revision, self.name
            ),
            size: self.size,
            sha256: &self.sha256,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Progress {
    pub voice: String,
    pub percent: u8,
}

pub struct Voices {
    dir: PathBuf,
    asked: Mutex<Vec<Voice>>,
    download: Running,
    /// The one that comes now, and when the last try left some without coming.
    coming: Mutex<(Option<Progress>, Option<Instant>)>,
}

impl Voices {
    pub fn new(dir: PathBuf) -> Self {
        // What a download cut by closing the app left.
        download::discard_parts(&dir);
        Self {
            dir,
            asked: Mutex::default(),
            download: Running::default(),
            coming: Mutex::default(),
        }
    }

    /// The ones to have, the first ones first. Whether to `fetch` them: they are others than before, or those that did not
    /// come have waited long enough.
    pub fn ask(&self, voices: Vec<Voice>) -> bool {
        let waited = |at: Instant| at.elapsed() >= RETRY;
        let again = self.coming.lock().unwrap().1.is_some_and(waited);
        let names = |voices: &[Voice]| voices.iter().map(Voice::file).collect::<Vec<_>>();
        let mut asked = self.asked.lock().unwrap();
        let others = names(&asked) != names(&voices);
        *asked = voices;
        again || others
    }

    /// The ones that are here, by name.
    pub fn here(&self) -> Vec<String> {
        let asked = self.asked.lock().unwrap();
        let here = (asked.iter()).filter(|voice| self.dir.join(voice.file()).exists());
        here.map(|voice| voice.name.clone()).collect()
    }

    /// The one that comes now, and whether the last try left some without coming.
    pub fn coming(&self) -> (Option<Progress>, bool) {
        let (coming, failed) = self.coming.lock().unwrap().clone();
        (coming, failed.is_some())
    }

    /// A voice on this PC, and its file.
    pub(super) fn find(&self, name: &str) -> Option<(Voice, PathBuf)> {
        let asked = self.asked.lock().unwrap();
        let voice = asked.iter().find(|voice| voice.name == name)?.clone();
        let file = self.dir.join(voice.file());
        file.exists().then_some((voice, file))
    }

    fn missing(&self) -> Vec<Voice> {
        let asked = self.asked.lock().unwrap().clone();
        (asked.into_iter())
            .filter(|voice| !self.dir.join(voice.file()).exists())
            .collect()
    }

    /// Downloads what is missing, one after the other, telling `changed` as it goes; nothing while it already does.
    pub async fn fetch(&self, changed: impl Fn()) {
        if self.missing().is_empty() {
            return;
        }
        let Some(stopped) = self.download.start() else {
            return;
        };
        self.coming.lock().unwrap().1 = None;
        let mut tried: Vec<String> = Vec::new();
        // Read again after each one: another language may have been asked for meanwhile.
        while let Some(voice) = (self.missing().into_iter()).find(|v| !tried.contains(&v.name)) {
            tried.push(voice.name.clone());
            let result = self.get(&voice, &changed, &stopped).await;
            let mut coming = self.coming.lock().unwrap();
            coming.0 = None;
            if let Err(e) = &result {
                log::warn!("studyAid's voice {} not downloaded: {e}", voice.name);
                coming.1 = Some(Instant::now());
            }
            drop(coming);
            changed();
            // With no connection, no other would come either.
            if stopped.load(Ordering::SeqCst) || matches!(result, Err(PortError::Unavailable(_))) {
                break;
            }
        }
        self.download.end();
    }

    /// Ends the downloads: asked for again, they go on.
    pub fn stop(&self) {
        self.asked.lock().unwrap().clear();
        self.download.cancel();
    }

    async fn get(
        &self,
        voice: &Voice,
        changed: &impl Fn(),
        stopped: &AtomicBool,
    ) -> Result<(), PortError> {
        let remote = voice.remote();
        let remote = remote.ok_or_else(|| PortError::Failed("not a voice".into()))?;
        let progress = |percent| {
            let voice = voice.name.clone();
            self.coming.lock().unwrap().0 = Some(Progress { voice, percent });
            changed();
        };
        let file = self.dir.join(voice.file());
        download::download(&remote, &file, progress, stopped).await?;
        // The same voice as it was trained before.
        let of = format!("{}.", voice.name);
        for entry in fs::read_dir(&self.dir).into_iter().flatten().flatten() {
            let same = entry.file_name().to_string_lossy().starts_with(&of);
            if same && entry.path() != file {
                let _ = fs::remove_file(entry.path());
            }
        }
        Ok(())
    }
}
