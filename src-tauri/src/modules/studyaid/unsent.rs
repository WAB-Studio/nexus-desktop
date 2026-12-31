//! Brings the student's edits to the server: one loop sends each file's latest text, one request at a time per file. The
//! server refuses a text made over another version than its own (`app/shared/work-files.ts`).

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures_util::future::join_all;
use tokio::sync::{Notify, OwnedMutexGuard, mpsc};
use tokio::time::{Instant, sleep_until, timeout};

use super::drafts::{FIRST_RETRY, Phase, State, Work, forget, hash};
use super::saves::{Conflict, Edit, FileOf, Keep, OpenedFile, UnsavedFile};
use crate::adapters::store::SqlCipherStore;
use crate::adapters::studyaid::files::{self, Saved};
use crate::adapters::studyaid::{Backend, StudyAidError};
use crate::ports::PortError;

/// After the last edit.
const PAUSE: Duration = Duration::from_millis(800);
const MAX_RETRY: Duration = Duration::from_secs(60);
/// What a flush waits at most: past it the work is still kept and sent.
const FLUSH: Duration = Duration::from_secs(60);

pub struct Saves {
    store: Arc<SqlCipherStore>,
    backend: Arc<Backend>,
    account: Account,
    /// The whole list, each time it changes.
    tell: mpsc::UnboundedSender<Vec<UnsavedFile>>,
    held: Mutex<Held>,
    wake: Notify,
}

/// Whose work goes to the server now; `None` while there is no server to send it to.
type Account = Box<dyn Fn() -> Option<String> + Send + Sync>;

#[derive(Default)]
struct Held {
    /// The last account's, also once it signed out. `None` until there is one.
    state: Option<State>,
    told: Vec<UnsavedFile>,
}

impl Saves {
    pub fn new(
        store: Arc<SqlCipherStore>,
        backend: Arc<Backend>,
        account: impl Fn() -> Option<String> + Send + Sync + 'static,
        tell: mpsc::UnboundedSender<Vec<UnsavedFile>>,
    ) -> Self {
        Self {
            store,
            backend,
            account: Box::new(account),
            tell,
            held: Mutex::default(),
            wake: Notify::new(),
        }
    }

    /// For as long as Nexus runs: sends each file when it is due.
    pub async fn run(self: Arc<Self>) {
        loop {
            match self.send_due() {
                Some(next) => tokio::select! {
                    () = sleep_until(next) => {}
                    () = self.wake.notified() => {}
                },
                None => self.wake.notified().await,
            }
        }
    }

    /// The link is back, or the account or the server is another: what failed is tried again now.
    pub fn back(&self) {
        let _ = self.with(|state| {
            let works = state.files.values_mut().filter_map(|f| f.work.as_mut());
            for work in works.filter(|work| matches!(work.phase, Phase::Retrying(_))) {
                (work.due, work.wait) = (Some(Instant::now()), FIRST_RETRY);
            }
        });
        self.wake.notify_one();
    }

    pub async fn open(&self, name: FileOf) -> Result<OpenedFile, StudyAidError> {
        let unsent = |state: &mut State| (state.unsent(&name), state.account.clone());
        if let (Some(unsent), _) = self.with(unsent)? {
            return Ok(unsent);
        }
        let turn = self.turn(&name).await?;
        let (_, account) = self.with(unsent)?;
        let found = match files::read(&self.backend, &name).await {
            Ok(found) => found,
            Err(e) => {
                self.give_back(turn);
                return self.with(unsent)?.0.ok_or(e);
            }
        };
        let opened = self.with(|state| {
            if state.account != account {
                return Err(StudyAidError::SignInRequired);
            }
            // Written while it was read.
            if let Some(unsent) = state.unsent(&name) {
                return Ok(unsent);
            }
            let (content, version) = found.map(|f| (f.content, f.version)).unzip();
            let file = state.files.entry(name.clone()).or_default();
            if file.head != version {
                file.over(version);
            }
            let version = file.opened.clone();
            Ok(OpenedFile { content, version })
        });
        self.give_back(turn);
        opened?
    }

    pub fn edit(&self, edit: Edit) -> Result<(), StudyAidError> {
        let mut held = self.last()?;
        let state = held.state.as_mut().ok_or(StudyAidError::SignInRequired)?;
        // Those of the exercise at hand are likely to be edited again.
        state.forget_saved(&self.store, Some(&edit.file.exercise_id));
        let file = state.files.entry(edit.file.clone()).or_default();
        let text: Arc<str> = edit.content.into();
        let over_another = file.opened != edit.version;
        if over_another {
            file.over(edit.version);
        }
        let work = (file.work).get_or_insert_with(|| Work::new(text.clone()));
        work.text = text;
        // Those two wait for the student, or for their next try.
        let waits = matches!(work.phase, Phase::Conflict(..) | Phase::Retrying(_));
        if over_another || !waits {
            (work.phase, work.due) = (Phase::Waiting, Some(Instant::now() + PAUSE));
        }
        let kept = file.keep(&self.store, &state.account, &edit.file);
        self.told(&mut held);
        self.wake.notify_one();
        kept
    }

    pub async fn flush(self: &Arc<Self>, exercise: Option<&str>) -> Result<(), StudyAidError> {
        let mine = |name: &FileOf| exercise.is_none_or(|id| name.exercise_id == id);
        let files: Vec<_> = {
            let held = self.last()?;
            let all = held.state.iter().flat_map(State::unsaved);
            all.map(|(name, _)| name)
                .filter(|name| mine(name))
                .cloned()
                .collect()
        };
        // On their own, so a request goes on when nobody waits for it any more.
        let sends = files.into_iter().map(|name| {
            let saves = self.clone();
            tauri::async_runtime::spawn(async move {
                let turn = saves.turn(&name).await?;
                saves.send(&name, turn).await
            })
        });
        let all = timeout(FLUSH, join_all(sends)).await;
        let all = all.map_err(|_| StudyAidError::Unreachable)?;
        all.into_iter()
            .try_for_each(|sent| sent.map_err(|_| StudyAidError::Failed)?)
    }

    pub fn unsaved(&self) -> Result<Vec<UnsavedFile>, StudyAidError> {
        match self.with(|state| state.list()) {
            Err(StudyAidError::SignInRequired) => Ok(Vec::new()),
            list => list,
        }
    }

    pub fn conflict(&self, name: &FileOf) -> Result<Conflict, StudyAidError> {
        self.with(|state| {
            let work = state.files.get(name)?.work.as_ref()?;
            let Phase::Conflict(theirs, _) = &work.phase else {
                return None;
            };
            Some(Conflict {
                mine: work.text.to_string(),
                theirs: theirs.content.clone(),
            })
        })?
        .ok_or(StudyAidError::Failed)
    }

    pub async fn resolve(&self, name: FileOf, keep: Keep) -> Result<OpenedFile, StudyAidError> {
        let opened = self.with(|state| {
            let Some(file) = state.files.get_mut(&name) else {
                return Ok(None);
            };
            let Some(work) = &mut file.work else {
                return Ok(None);
            };
            let theirs = match (&work.phase, keep) {
                (Phase::Conflict(theirs, _), _) => Some(theirs.clone()),
                // Not asked for: its exercise may be gone.
                (Phase::Refused(_), Keep::Theirs) => None,
                _ => return Ok(None),
            };
            let (content, version) = theirs.map(|file| (file.content, file.version)).unzip();
            if let Keep::Theirs = keep {
                forget(&self.store, &state.account, &name)?;
                file.work = None;
                file.over(version.clone());
                return Ok(Some(OpenedFile { content, version }));
            }
            (work.phase, work.due) = (Phase::Waiting, Some(Instant::now()));
            file.head = version;
            file.sent.clear();
            // Not kept, the student is asked again if Nexus dies before it is sent.
            let _ = file.keep(&self.store, &state.account, &name);
            Ok(state.unsent(&name))
        })??;
        self.wake.notify_one();
        match opened {
            Some(opened) => Ok(opened),
            // It ended by itself.
            None => self.open(name).await,
        }
    }

    /// The student deleted their data: none of it is kept nor sent.
    pub fn forget(&self, account: &str) -> Result<(), PortError> {
        // Held to the end, so what is being sent keeps nothing after it.
        let mut held = self.held();
        held.state = None;
        self.told(&mut held);
        self.store.forget_work(account)
    }

    /// Sends what is due, and answers when the next is.
    fn send_due(self: &Arc<Self>) -> Option<Instant> {
        let now = Instant::now();
        self.with(|state| {
            let mut next: Option<Instant> = None;
            for (name, file) in &state.files {
                let Some(due) = file.work.as_ref().and_then(|work| work.due) else {
                    continue;
                };
                if due > now {
                    next = Some(next.map_or(due, |next| next.min(due)));
                } else if let Ok(turn) = file.turn.clone().try_lock_owned() {
                    let (saves, name) = (self.clone(), name.clone());
                    tauri::async_runtime::spawn(async move { saves.send(&name, turn).await });
                }
                // Else whoever has the turn wakes the loop when it is done.
            }
            next
        })
        .ok()?
    }

    /// To ask the server for the file, once no one else does.
    async fn turn(&self, name: &FileOf) -> Result<OwnedMutexGuard<()>, StudyAidError> {
        let turn = self.with(|state| {
            let file = state.files.entry(name.clone()).or_default();
            file.turn.clone()
        })?;
        Ok(turn.lock_owned().await)
    }

    fn give_back(&self, turn: OwnedMutexGuard<()>) {
        drop(turn);
        self.wake.notify_one();
    }

    /// Sends the file's text as it is now; fine once the server has it.
    async fn send(&self, name: &FileOf, turn: OwnedMutexGuard<()>) -> Result<(), StudyAidError> {
        let mut sent = self.try_send(name).await;
        if let Ok(false) = sent {
            sent = self.try_send(name).await;
        }
        self.give_back(turn);
        sent?.then_some(()).ok_or(StudyAidError::Failed)
    }

    /// `false`: it goes again, over an earlier text of this computer's whose answer was lost.
    async fn try_send(&self, name: &FileOf) -> Result<bool, StudyAidError> {
        let begun = self.with(|state| {
            let Some(file) = state.files.get_mut(name) else {
                return Ok(None);
            };
            let Some(work) = &mut file.work else {
                return Ok(None);
            };
            match &work.phase {
                Phase::Saved => return Ok(None),
                Phase::Conflict(_, message) => return Err(refused(message)),
                _ => work.due = None,
            }
            let text = work.text.clone();
            let hash = hash(&text);
            if !file.sent.contains(&hash) {
                file.sent.push(hash);
                // If Nexus dies before the answer, the next one still knows this text as its own.
                let _ = file.keep(&self.store, &state.account, name);
            }
            let (opened, head) = (file.opened.clone(), file.head.clone());
            Ok(Some((state.account.clone(), text, opened, head)))
        })??;
        let Some((account, text, opened, head)) = begun else {
            return Ok(true);
        };
        let answer = files::save(&self.backend, name, &text, head).await;

        let mut held = self.held();
        let state = held.state.as_mut().filter(|state| state.account == account);
        let state = state.ok_or(StudyAidError::SignInRequired)?;
        let Some(file) = state.files.get_mut(name) else {
            return Ok(true);
        };
        let Some(work) = &mut file.work else {
            return Ok(true);
        };
        let newer = !Arc::ptr_eq(&work.text, &text);
        // A newer one waits its own time, whatever this one's answer.
        let after = |work: &mut Work, phase| {
            work.phase = if newer { Phase::Waiting } else { phase };
            work.due = newer.then(|| work.due.unwrap_or(Instant::now() + PAUSE));
        };
        let outcome = match answer {
            Ok(Saved::Now { version }) => {
                work.wait = FIRST_RETRY;
                after(work, Phase::Saved);
                // Unless another version was opened meanwhile, and the text now comes from that one.
                if file.opened == opened {
                    file.head = Some(version);
                    file.sent.clear();
                }
                Ok(true)
            }
            Ok(Saved::Conflict { current, .. }) if file.sent.contains(&hash(&current.content)) => {
                file.head = Some(current.version);
                work.due = Some(Instant::now() + FIRST_RETRY);
                Ok(false)
            }
            Ok(Saved::Conflict { error, current }) => {
                let refusal = refused(&error);
                (work.phase, work.due) = (Phase::Conflict(current, error), None);
                Err(refusal)
            }
            Err(e @ StudyAidError::Refused { .. }) => {
                after(work, Phase::Refused(e.clone()));
                Err(e)
            }
            Err(e) => {
                work.phase = Phase::Retrying(e.clone());
                work.due = Some(Instant::now() + work.wait);
                work.wait = (work.wait * 2).min(MAX_RETRY);
                Err(e)
            }
        };
        // Not kept, it is sent again after a restart, which the server takes as saved.
        let _ = file.keep(&self.store, &account, name);
        self.told(&mut held);
        outcome
    }

    fn held(&self) -> MutexGuard<'_, Held> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// With the files of the account whose server this is; `SignInRequired` while there is none.
    fn now(&self) -> Result<MutexGuard<'_, Held>, StudyAidError> {
        let mut held = self.held();
        let Some(account) = (self.account)() else {
            if let Some(state) = &mut held.state {
                state.forget_saved(&self.store, None);
            }
            // Kept for its student, and not shown to another.
            self.say(&mut held, Vec::new());
            return Err(StudyAidError::SignInRequired);
        };
        if held
            .state
            .as_ref()
            .is_none_or(|state| state.account != account)
        {
            held.state = Some(State::load(&self.store, account)?);
        }
        Ok(held)
    }

    /// `now`; signed out meanwhile, the work is still of whoever was here.
    fn last(&self) -> Result<MutexGuard<'_, Held>, StudyAidError> {
        match self.now() {
            Err(StudyAidError::SignInRequired) => Ok(self.held()),
            now => now,
        }
    }

    fn with<T>(&self, work: impl FnOnce(&mut State) -> T) -> Result<T, StudyAidError> {
        let mut held = self.now()?;
        let done = held.state.as_mut().map(work);
        self.told(&mut held);
        done.ok_or(StudyAidError::SignInRequired)
    }

    fn told(&self, held: &mut Held) {
        let list = held.state.as_ref().map(State::list);
        self.say(held, list.unwrap_or_default());
    }

    /// Under the lock, so what is told last is how it is.
    fn say(&self, held: &mut Held, list: Vec<UnsavedFile>) {
        if held.told != list {
            let _ = self.tell.send(list.clone());
            held.told = list;
        }
    }
}

fn refused(message: &str) -> StudyAidError {
    StudyAidError::Refused {
        status: 409,
        message: message.into(),
    }
}
