//! studyAid's news (RF-34): one connection to the server while the module is ready, which also says whether the server is
//! there. It tries again by itself, later each time; what was said meanwhile is not said again, so whoever listens asks
//! for everything anew when the link is back.

use std::time::Duration;

use serde::Serialize;
use tokio::sync::{Notify, watch};
use tokio::time::{Instant, sleep, timeout};

use crate::adapters::studyaid::events::Event;
use crate::adapters::studyaid::{ApiRequest, Backend, StudyAidError};

const PATH: &str = "/api/notifications";
const FIRST_RETRY: Duration = Duration::from_secs(5);
const MAX_RETRY: Duration = Duration::from_secs(60);
/// How long `reconnect` waits for the try it asked for.
const ANSWER: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum Link {
    Up,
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
        if *link.borrow_and_update() != Link::Up {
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
            let code = Some(ended.code());
            self.say(Link::Down { code }, &on);
            // One that lasted: the next try comes soon.
            if started.elapsed() > MAX_RETRY {
                delay = FIRST_RETRY;
            }
            // Only an update or another account helps: no use trying by itself.
            let settled = matches!(
                ended,
                StudyAidError::UpdateRequired | StudyAidError::NotAllowed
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

    /// Why the connection ended.
    async fn connect(&self, backend: &Backend, on: &impl Fn(Heard)) -> StudyAidError {
        let mut events = match backend.events(&ApiRequest::get(PATH)).await {
            Ok(events) => events,
            Err(e) => return e,
        };
        log::info!("studyAid: news connected");
        self.say(Link::Up, on);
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
