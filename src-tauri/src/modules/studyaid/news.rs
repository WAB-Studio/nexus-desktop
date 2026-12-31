//! studyAid's news (RF-34): one connection to the server while the module is ready, which also says whether the server is
//! there: one that answers its requests is, with or without its news. It tries again by itself, later each time; what was said meanwhile is not said again, so whoever listens asks
//! for everything anew when the link is back.

use std::time::Duration;

use serde::Serialize;
use serde::de::IgnoredAny;
use tokio::sync::{Notify, watch};
use tokio::time::{Instant, sleep, timeout};

use crate::adapters::studyaid::events::Event;
use crate::adapters::studyaid::{ApiRequest, Backend, StudyAidError};

const PATH: &str = "/api/notifications";
/// What was said lately: asked to learn whether the server answers when its news do not come.
const RECENT: &str = "/api/notifications/recent";
const FIRST_RETRY: Duration = Duration::from_secs(5);
const MAX_RETRY: Duration = Duration::from_secs(60);
/// How long `reconnect` waits for the try it asked for.
const ANSWER: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum Link {
    /// The server answers. `news`: they come too; when they come again, what was said meanwhile has to be asked for.
    Up { news: bool },
    /// `code`: why the last try failed; without it, none has ended yet.
    Down {
        #[serde(skip_serializing_if = "Option::is_none")]
        code: Option<&'static str>,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub enum Heard {
    /// It changed.
    Link(Link),
    News(Event),
}

pub struct News {
    /// Set again at each try, also with the same.
    link: watch::Sender<Link>,
    retry: Notify,
}

impl Default for News {
    fn default() -> Self {
        Self {
            link: watch::Sender::new(Link::Down { code: None }),
            retry: Notify::new(),
        }
    }
}

impl News {
    pub fn link(&self) -> Link {
        *self.link.borrow()
    }

    /// Tries now, and answers how it went.
    pub async fn reconnect(&self) -> Link {
        let mut link = self.link.subscribe();
        if *link.borrow_and_update() != (Link::Up { news: true }) {
            self.retry.notify_one();
            // Past it, the link as it was: the try goes on.
            let _ = timeout(ANSWER, link.changed()).await;
        }
        self.link()
    }

    /// For as long as Nexus runs. `server`: the address of the one to listen to, `None` while there is none to.
    pub async fn listen(
        &self,
        backend: &Backend,
        mut server: watch::Receiver<Option<String>>,
        on: impl Fn(Heard),
    ) {
        log::info!("studyAid: news watch started");
        let mut delay = FIRST_RETRY;
        loop {
            let there = server.borrow_and_update().is_some();
            if !there {
                self.say(Link::Down { code: None }, &on);
                if server.changed().await.is_err() {
                    return;
                }
                delay = FIRST_RETRY;
                continue;
            }
            let started = Instant::now();
            let ended = tokio::select! {
                ended = self.connect(backend, &on) => ended,
                changed = server.changed() => {
                    if changed.is_err() {
                        return;
                    }
                    // Another server, or none: this one's link says nothing of it.
                    self.say(Link::Down { code: None }, &on);
                    delay = FIRST_RETRY;
                    continue;
                }
            };
            log::info!("studyAid: news ended: {ended}");
            // One that lasted: the next try comes soon. A try that never connected may take as long.
            if self.link() == (Link::Up { news: true }) && started.elapsed() > delay {
                delay = FIRST_RETRY;
            }
            let down = self.down(backend, ended).await;
            let link = match &down {
                None => Link::Up { news: false },
                Some(error) => Link::Down {
                    code: Some(error.code()),
                },
            };
            self.say(link, &on);
            // Only an update, another account or another test run helps: no use trying by itself.
            let settled = matches!(
                down,
                Some(
                    StudyAidError::UpdateRequired
                        | StudyAidError::NotAllowed
                        | StudyAidError::NotJoined
                        | StudyAidError::TestRun
                )
            );
            tokio::select! {
                () = sleep(delay), if !settled => delay = (delay * 2).min(MAX_RETRY),
                () = self.retry.notified() => {}
                changed = server.changed() => {
                    if changed.is_err() {
                        return;
                    }
                    delay = FIRST_RETRY;
                }
            }
        }
    }

    /// Why the server is not there, now that its news ended; `None` when it answers.
    async fn down(&self, backend: &Backend, ended: StudyAidError) -> Option<StudyAidError> {
        let answer = timeout(ANSWER, backend.read::<IgnoredAny>(RECENT)).await;
        match answer.unwrap_or(Err(StudyAidError::Unreachable)) {
            Ok(_) => None,
            // They deleted their data, or are no longer a student.
            Err(e @ (StudyAidError::NotAllowed | StudyAidError::NotJoined)) => Some(e),
            // It said goodbye: it is not that the network is down.
            Err(_) if ended == StudyAidError::Restarting => Some(ended),
            Err(e) => Some(e),
        }
    }

    /// Why the connection ended.
    async fn connect(&self, backend: &Backend, on: &impl Fn(Heard)) -> StudyAidError {
        let mut events = match backend.events(&ApiRequest::get(PATH)).await {
            Ok(events) => events,
            Err(e) => return e,
        };
        log::info!("studyAid: news connected");
        self.say(Link::Up { news: true }, on);
        loop {
            match events.next().await {
                Ok(Some(event)) => on(Heard::News(event)),
                // The server never ends them but to stop.
                Ok(None) => return StudyAidError::Restarting,
                Err(e) => return e,
            }
        }
    }

    fn say(&self, link: Link, on: &impl Fn(Heard)) {
        if self.link.send_replace(link) != link {
            on(Heard::Link(link));
        }
    }
}
