//! The student's files as the core has them: what the page wrote, what is in the store and what the server is known to
//! have. No request is made here (`unsent.rs`).

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use sha2::{Digest, Sha256};
use tokio::sync::Mutex as Turn;
use tokio::time::Instant;

use super::saves::{FileOf, OpenedFile, UnsavedFile, Unsent};
use crate::adapters::store::SqlCipherStore;
use crate::adapters::studyaid::StudyAidError;
use crate::adapters::studyaid::files::Versioned;
use crate::adapters::studyaid_store::{Change, KeptFile};
use crate::ports::PortError;

pub const FIRST_RETRY: Duration = Duration::from_secs(2);

pub enum Phase {
    /// On the server: its text stays only for the next edit to be kept as a change of it.
    Saved,
    Waiting,
    Retrying(StudyAidError),
    Refused(StudyAidError),
    /// The server's file, and what it said.
    Conflict(Versioned, String),
}

/// A file with an edit.
pub struct Work {
    pub text: Arc<str>,
    pub phase: Phase,
    /// When it is sent; `None` while it waits for its answer or for the student.
    pub due: Option<Instant>,
    /// Before the next try, if this one fails.
    pub wait: Duration,
    /// Its whole text in the store, and what the changes kept over it since have added up to.
    whole: Arc<str>,
    written: usize,
}

#[derive(Default)]
pub struct File {
    /// The version the page's text comes from.
    pub opened: Option<String>,
    /// The server's version that goes with it: another once this core saved it.
    pub head: Option<String>,
    /// Hashes of the texts sent over `head` with no answer yet: one of them on the server is not another computer's.
    pub sent: Vec<String>,
    /// Held by whoever asks the server for the file.
    pub turn: Arc<Turn<()>>,
    pub work: Option<Work>,
}

#[derive(Default)]
pub struct State {
    /// Whose files these are.
    pub account: String,
    pub files: BTreeMap<FileOf, File>,
}

impl State {
    /// What an earlier run left unsent, to be sent now.
    pub fn load(store: &SqlCipherStore, account: String) -> Result<Self, StudyAidError> {
        let kept = store.unsent_files(&account).map_err(not_kept)?;
        let files = kept.into_iter().filter_map(File::found).collect();
        Ok(Self { account, files })
    }

    pub fn unsaved(&self) -> impl Iterator<Item = (&FileOf, &Work)> {
        (self.files.iter()).filter_map(|(name, file)| Some((name, file.unsent()?)))
    }

    pub fn list(&self) -> Vec<UnsavedFile> {
        let one = |(file, work): (&FileOf, &Work)| {
            let (state, error) = match &work.phase {
                Phase::Saved | Phase::Waiting => (Unsent::Waiting, None),
                Phase::Retrying(e) => (Unsent::Retrying, Some(e.clone())),
                Phase::Refused(e) => (Unsent::Refused, Some(e.clone())),
                Phase::Conflict(..) => (Unsent::Conflict, None),
            };
            let file = file.clone();
            UnsavedFile { file, state, error }
        };
        self.unsaved().map(one).collect()
    }

    /// The file as the page left it, while the server doesn't have it so.
    pub fn unsent(&self, name: &FileOf) -> Option<OpenedFile> {
        let file = self.files.get(name)?;
        Some(OpenedFile {
            content: Some(file.unsent()?.text.to_string()),
            version: file.opened.clone(),
        })
    }

    /// The texts already on the server, but `except`'s.
    pub fn forget_saved(&mut self, store: &SqlCipherStore, except: Option<&str>) {
        for (name, file) in &mut self.files {
            let saved = |work: &mut Work| matches!(work.phase, Phase::Saved);
            if except != Some(&name.exercise_id) && file.work.take_if(saved).is_some() {
                let _ = forget(store, &self.account, name);
            }
        }
    }
}

impl File {
    fn found((kept, whole): (KeptFile, String)) -> Option<(FileOf, Self)> {
        let Some(text) = kept.change.apply(&whole) else {
            log::error!("studyAid: an unsent file could not be read back");
            return None;
        };
        let mut work = Work::new(text.into());
        work.due = Some(Instant::now());
        (work.whole, work.written) = (whole.into(), kept.change.middle.len());
        let file = Self {
            opened: kept.opened,
            head: kept.head,
            sent: kept.sent,
            turn: Arc::default(),
            work: Some(work),
        };
        let name = FileOf {
            exercise_id: kept.exercise,
            path: kept.path,
        };
        Some((name, file))
    }

    fn unsent(&self) -> Option<&Work> {
        (self.work.as_ref()).filter(|work| !matches!(work.phase, Phase::Saved))
    }

    /// Its text comes from `version` now, and nothing sent before counts for it.
    pub fn over(&mut self, version: Option<String>) {
        self.head = version.clone();
        self.opened = version;
        self.sent.clear();
    }

    /// In the store, as it is now.
    pub fn keep(
        &mut self,
        store: &SqlCipherStore,
        account: &str,
        name: &FileOf,
    ) -> Result<(), StudyAidError> {
        let Some(work) = &mut self.work else {
            return Ok(());
        };
        let mut change = Change::between(&work.whole, &work.text);
        let written = work.written.saturating_add(change.middle.len());
        // A large file is not written whole at each stroke: only once its changes have cost as much.
        let whole = (written > work.whole.len()).then(|| work.text.clone());
        if whole.is_some() {
            change = Change::default();
        }
        let kept = KeptFile {
            exercise: name.exercise_id.clone(),
            path: name.path.clone(),
            opened: self.opened.clone(),
            head: self.head.clone(),
            sent: self.sent.clone(),
            unsent: !matches!(work.phase, Phase::Saved),
            change,
        };
        (store.keep_file(account, &kept, whole.as_deref())).map_err(not_kept)?;
        (work.whole, work.written) = match whole {
            Some(whole) => (whole, 0),
            None => (work.whole.clone(), written),
        };
        Ok(())
    }
}

impl Work {
    /// Not in the store yet.
    pub fn new(text: Arc<str>) -> Self {
        Self {
            text,
            phase: Phase::Waiting,
            due: None,
            wait: FIRST_RETRY,
            whole: "".into(),
            written: usize::MAX,
        }
    }
}

pub fn forget(store: &SqlCipherStore, account: &str, name: &FileOf) -> Result<(), StudyAidError> {
    (store.forget_file(account, &name.exercise_id, &name.path)).map_err(not_kept)
}

pub fn hash(text: &str) -> String {
    let hash = Sha256::digest(text.as_bytes());
    hash.iter().map(|b| format!("{b:02x}")).collect()
}

/// The store's own error says nothing the student can use.
fn not_kept(error: PortError) -> StudyAidError {
    log::error!("studyAid: work not kept in the store: {error}");
    StudyAidError::Failed
}
