//! One flow while it runs: the server's answers in, its tasks to the sidecar and their results back, and all it says to
//! whoever watches.

use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use chrono::{DateTime, Utc};
use futures_util::StreamExt;
use futures_util::future::BoxFuture;
use futures_util::stream::FuturesUnordered;
use serde_json::{Value, json};
use tauri::ipc::Channel;
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};
use tokio::sync::{oneshot, watch};

use super::flows::{FlowInfo, FlowMessage, Flows};
use crate::adapters::claude::runner::{Callback, Said, result, stopped};
use crate::adapters::studyaid::StudyAidError;
use crate::adapters::studyaid::flow::{
    Answer, Asked, Given, Line, Refusal, Reply, Sessions, State, Told,
};

pub enum Order {
    Watch(Channel<FlowMessage>),
    /// The page that watched is gone.
    PageGone,
    Stop,
}

#[derive(Clone, Copy)]
pub enum Origin {
    Student,
    Work { waited: bool },
}

/// A flow while it runs. Dropped, its requests and its tasks stop.
pub struct Driven {
    flows: Arc<Flows>,
    info: FlowInfo,
    line: Arc<Line>,
    /// Its tasks wait for room among those nobody waits for.
    queues: bool,
    said: Vec<(u64, String, Value)>,
    pages: Vec<Channel<FlowMessage>>,
    jobs: FuturesUnordered<BoxFuture<'static, Answer>>,
    stop: watch::Sender<bool>,
}

impl Driven {
    pub fn new(
        flows: Arc<Flows>,
        info: FlowInfo,
        page: Option<Channel<FlowMessage>>,
        origin: Origin,
    ) -> Self {
        let queues = matches!(origin, Origin::Work { waited: false });
        let line = Line::new(flows.backend.clone(), info.id, queues).into();
        Self {
            flows,
            info,
            line,
            queues,
            said: Vec::new(),
            pages: page.into_iter().collect(),
            jobs: FuturesUnordered::new(),
            stop: watch::Sender::new(false),
        }
    }

    pub async fn drive(
        mut self,
        args: Value,
        mut orders: UnboundedReceiver<Order>,
        taken: oneshot::Sender<Result<FlowInfo, StudyAidError>>,
    ) {
        let (name, id) = (self.info.flow.clone(), self.info.id);
        self.jobs
            .push(Box::pin(self.line.clone().start(name.clone(), args)));
        let mut taken = Some(taken);
        let (say, mut heard) = unbounded_channel::<Said>();
        let mut alive = std::pin::pin!(self.line.clone().alive());
        let end = loop {
            tokio::select! {
                // First what its tasks said: the server's answers come after it.
                biased;
                Some((event, data)) = heard.recv() => self.say(event, data),
                order = orders.recv() => match order {
                    Some(Order::Watch(page)) => self.join(page),
                    Some(Order::PageGone) => self.pages.clear(),
                    Some(Order::Stop) => {
                        log::info!("studyAid: flow {name} {id} stopped by the student");
                        self.jobs.push(Box::pin(self.line.clone().cancel()));
                    }
                    None => break FlowMessage::Failed(StudyAidError::Unreachable),
                },
                Some((asked, answer)) = self.jobs.next() => {
                    if let Some(taken) = taken.take() {
                        if let Err(e) = answer {
                            log::warn!("studyAid: flow {name} {id} did not start: {}", code(&e));
                            self.flows.over(id);
                            let _ = taken.send(Err(e));
                            return;
                        }
                        log::info!("studyAid: flow {name} {id} started");
                        self.flows.taken(id);
                        let _ = taken.send(Ok(self.info.clone()));
                    }
                    match answer {
                        Ok(reply) => if let Some(end) = self.hear(asked, reply, &say) {
                            break end;
                        },
                        Err(e) => break FlowMessage::Failed(e),
                    }
                }
                () = &mut alive => {}
            }
        };
        match &end {
            FlowMessage::Failed(e) => log::warn!("studyAid: flow {name} {id} failed: {}", code(e)),
            _ => log::info!("studyAid: flow {name} {id} done"),
        }
        // Its tasks stop, if any is left.
        self.jobs.clear();
        self.flows.over(id);
        // Whoever came to watch just before gets it all too.
        while let Ok(order) = orders.try_recv() {
            if let Order::Watch(page) = order {
                self.join(page);
            }
        }
        self.pages.iter().for_each(|page| tell(page, end.clone()));
    }

    /// Takes in an answer: what is new in it, and how the flow ended.
    fn hear(
        &mut self,
        asked: Asked,
        reply: Reply,
        say: &UnboundedSender<Said>,
    ) -> Option<FlowMessage> {
        if asked == Asked::Stop {
            // After the server knows: a task that just stops would count as one that failed.
            self.stop.send_replace(true);
        }
        // Two requests may bring the same.
        let after = self.line.after();
        let mut last = after;
        for Told { seq, event, data } in reply.events {
            last = last.max(seq);
            if seq > after {
                self.say(event, data);
            }
        }
        for Given { seq, task } in reply.tasks {
            last = last.max(seq);
            if seq > after {
                self.jobs.push(Box::pin(perform(
                    self.flows.clone(),
                    self.line.clone(),
                    task,
                    self.queues,
                    self.stop.subscribe(),
                    say.clone(),
                )));
            }
        }
        self.line.heard(last);
        if let Some(Sessions { forget }) = reply.sessions {
            self.flows.runner.forget(forget);
        }
        match reply.state {
            State::Running => {
                if matches!(asked, Asked::Start | Asked::More) {
                    self.jobs.push(Box::pin(self.line.clone().more()));
                }
                None
            }
            State::Done => Some(FlowMessage::Done { value: reply.value }),
            State::Failed => {
                Some(FlowMessage::Failed(reply.error.map_or(
                    StudyAidError::Failed,
                    |Refusal { status, message }| StudyAidError::Refused { status, message },
                )))
            }
        }
    }

    fn say(&mut self, event: String, data: Value) {
        let at_ms = now_ms();
        let message = FlowMessage::Event {
            at_ms,
            event: event.clone(),
            data: data.clone(),
        };
        self.pages
            .iter()
            .for_each(|page| tell(page, message.clone()));
        // A reply comes in hundreds of pieces: together, for who comes late.
        if let Some((_, last, written)) = self.said.last_mut()
            && event == "delta"
            && *last == event
            && let (Some(Value::String(written)), Some(more)) =
                (written.get_mut("text"), data["text"].as_str())
        {
            written.push_str(more);
        } else {
            self.said.push((at_ms, event, data));
        }
    }

    fn join(&mut self, page: Channel<FlowMessage>) {
        for (at_ms, event, data) in self.said.iter().cloned() {
            tell(&page, FlowMessage::Event { at_ms, event, data });
        }
        self.pages.push(page);
    }
}

/// Runs a task and sends its result until the server has it.
async fn perform(
    flows: Arc<Flows>,
    line: Arc<Line>,
    task: Value,
    queues: bool,
    mut stop: watch::Receiver<bool>,
    say: UnboundedSender<Said>,
) -> Answer {
    let id = task["id"].as_str().unwrap_or_default().to_string();
    let started = chrono::Utc::now();
    let not_run = |outcome: Value| result(started, None, outcome);
    let room = async {
        match queues {
            true => flows.background.acquire().await.ok(),
            false => None,
        }
    };
    let result = tokio::select! {
        biased;
        () = stopped(&mut stop) => not_run(json!({ "kind": "stopped" })),
        _room = room => match flows.proxy().await {
            Ok(proxy) => {
                let back = Callback { base: &proxy.base, key: &proxy.key };
                let mut result = flows.runner.run(task, back, stop.clone(), &say).await;
                let outcome = &mut result["outcome"];
                if let Some(why) = proxy.failure(&id)
                    && outcome["code"] == "tools_unavailable"
                {
                    let said = outcome["message"].as_str().unwrap_or_default();
                    outcome["message"] = format!("{said} ({why})").into();
                }
                result
            }
            Err(e) => {
                log::warn!("studyAid: the agents' way to the server did not open: {:?}", e.kind());
                let message = "the local proxy did not open";
                not_run(json!({ "kind": "failed", "code": "sdk_error", "message": message }))
            }
        },
    };
    if result["outcome"]["kind"] == "usage_limit" {
        flows.limit.send_replace(Some(resets(&result["outcome"])));
    }
    line.result(id, result).await
}

/// When the plan's limit ends; in an hour when nobody said, as the server takes it.
fn resets(outcome: &Value) -> DateTime<Utc> {
    let said = outcome["resetsAt"].as_str();
    let said = said.and_then(|at| DateTime::parse_from_rfc3339(at).ok());
    said.map_or(Utc::now() + chrono::Duration::hours(1), |at| at.to_utc())
}

/// For the log, which never has the server's words.
fn code(error: &StudyAidError) -> String {
    match error {
        StudyAidError::Refused { status, .. } => format!("refused with {status}"),
        error => error.code().into(),
    }
}

fn tell(page: &Channel<FlowMessage>, message: FlowMessage) {
    // One that is gone finds the flow again.
    let _ = page.send(message);
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}
