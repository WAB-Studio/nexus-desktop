//! An agent's task: the runner does it, with its way to the server, and what it writes goes meanwhile.

use std::sync::Arc;
use std::time::Duration;

use serde::de::IgnoredAny;
use serde_json::{Value, json};
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};
use tokio::sync::watch;
use tokio::time::timeout;

use super::Worker;
use crate::adapters::claude::runner::{Callback, Said, result, stopped};
use crate::adapters::studyaid::proxy::Proxy;

/// How often what an agent writes is sent (`SAY_MS`).
const SAY: Duration = Duration::from_millis(150);

impl Worker {
    pub(super) async fn agent(
        &self,
        id: &str,
        task: Value,
        stop: watch::Receiver<bool>,
    ) -> Option<Value> {
        let (say, mut heard) = unbounded_channel();
        // Refused halfway, the agent stops.
        let (result, (part, events)) =
            tokio::try_join!(async { Ok(self.run(id, task, stop, say).await) }, async {
                self.say(id, &mut heard).await.ok_or(())
            },)
            .ok()?;
        Some(json!({ "kind": "agent", "part": part, "events": events, "result": result }))
    }

    /// Sends what the agent writes, a part after another, and answers the last one, which goes with the result.
    async fn say(
        &self,
        id: &str,
        heard: &mut UnboundedReceiver<Said>,
    ) -> Option<(u32, Vec<Value>)> {
        let mut part = 1;
        while let Some(said) = heard.recv().await {
            let mut events = Vec::new();
            join(&mut events, said);
            let all = async {
                while let Some(said) = heard.recv().await {
                    join(&mut events, said);
                }
            };
            if timeout(SAY, all).await.is_ok() {
                return Some((part, events));
            }
            let said = json!({ "part": part, "events": events });
            self.ask::<IgnoredAny>(id, "said", &said).await?;
            part += 1;
        }
        Some((part, Vec::new()))
    }

    async fn run(
        &self,
        id: &str,
        task: Value,
        mut stop: watch::Receiver<bool>,
        say: UnboundedSender<Said>,
    ) -> Value {
        let started = chrono::Utc::now();
        let not_run = |outcome: Value| result(started, None, outcome);
        let proxy = tokio::select! {
            biased;
            () = stopped(&mut stop) => return not_run(json!({ "kind": "stopped" })),
            proxy = self.proxy() => match proxy {
                Ok(proxy) => proxy,
                Err(e) => {
                    log::warn!("studyAid: the agents' way to the server did not open: {:?}", e.kind());
                    let message = "the local proxy did not open";
                    return not_run(json!({ "kind": "failed", "code": "sdk_error", "message": message }));
                }
            },
        };
        let back = Callback {
            base: &proxy.base,
            key: &proxy.key,
        };
        let mut result = self.runner.run(task, back, stop, &say).await;
        let outcome = &mut result["outcome"];
        if let Some(why) = proxy.failure(id)
            && outcome["code"] == "tools_unavailable"
        {
            let said = outcome["message"].as_str().unwrap_or_default();
            outcome["message"] = format!("{said} ({why})").into();
        }
        result
    }

    async fn proxy(&self) -> Result<&Arc<Proxy>, std::io::Error> {
        let serve = || async {
            let draw = self.draw.lock().unwrap().take();
            let draw = draw.ok_or_else(|| std::io::Error::other("it failed before"))?;
            Proxy::serve(self.backend.clone(), draw).await
        };
        self.proxy.get_or_try_init(serve).await
    }
}

/// More of a reply goes with what was just said of it.
fn join(events: &mut Vec<Value>, (event, data): Said) {
    if event == "delta"
        && let Some(last) = events.last_mut()
        && last["event"] == "delta"
        && let (Value::String(text), Some(more)) =
            (&mut last["data"]["text"], data["text"].as_str())
    {
        text.push_str(more);
        return;
    }
    events.push(json!({ "event": event, "data": data }));
}
