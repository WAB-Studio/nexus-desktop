//! The voices' files: which ones this student needs is the page's to say, out of studyAid's own catalog.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};

use crate::adapters::download::{self, Remote, Running};
use crate::ports::PortError;

const SOURCE: &str = "https://huggingface.co/rhasspy/piper-voices/resolve/";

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

/// Letters, digits, `_` and `-`: it can name a file.
pub(super) fn safe(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || "_-".contains(c))
}

/// How the voices asked for stand, for the page.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Standing {
    /// Not on this PC, in the order they come.
    pub missing: Vec<String>,
    pub downloading: Option<Progress>,
    /// The last try left some without coming: asking again tries again.
    pub failed: bool,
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
    standing: Mutex<(Option<Progress>, bool)>,
}

impl Voices {
    pub fn new(dir: PathBuf) -> Self {
        // What a download cut by closing the app left.
        download::discard_parts(&dir);
        Self {
            dir,
            asked: Mutex::default(),
            download: Running::default(),
            standing: Mutex::default(),
        }
    }

    /// The student's voices, the first ones first.
    pub fn ask(&self, voices: Vec<Voice>) {
        *self.asked.lock().unwrap() = voices;
    }

    pub fn standing(&self) -> Standing {
        let missing = self.missing().into_iter().map(|voice| voice.name).collect();
        let (downloading, failed) = self.standing.lock().unwrap().clone();
        Standing {
            missing,
            downloading,
            failed,
        }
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
        self.standing.lock().unwrap().1 = false;
        let mut tried: Vec<String> = Vec::new();
        // Read again after each one: another language may have been asked for meanwhile.
        while let Some(voice) = (self.missing().into_iter()).find(|v| !tried.contains(&v.name)) {
            tried.push(voice.name.clone());
            let result = self.get(&voice, &changed, &stopped).await;
            let mut standing = self.standing.lock().unwrap();
            standing.0 = None;
            if let Err(e) = &result {
                log::warn!("studyAid's voice {} not downloaded: {e}", voice.name);
                standing.1 = true;
            }
            drop(standing);
            changed();
            // With no connection, no other would come either.
            if stopped.load(Ordering::SeqCst) || matches!(result, Err(PortError::Unavailable(_))) {
                break;
            }
        }
        self.download.end();
    }

    /// Ends the downloads: asking again goes on with them.
    pub fn stop(&self) {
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
            self.standing.lock().unwrap().0 = Some(Progress { voice, percent });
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
