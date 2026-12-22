//! RF-34, RF-39: what studyAid's server has to do with no one asking. It runs here, within a limit, one computer at a time,
//! without holding the other background jobs.

use std::sync::Arc;
use std::time::Duration;

use nexus_lib::core::background::{BackgroundJobs, Job, JobState};
use nexus_lib::modules::studyaid::work::Work;
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use tokio::sync::watch;
use tokio::time::{sleep, timeout};

use crate::studyaid_server::{Happens, set, task};

#[test]
fn pending_work_runs_within_its_limit_and_never_holds_the_other_jobs() {
    block_on(async {
        let mut set = set(|happens| match happens {
            Happens::Start("agent-work", item) if item["id"] == "taken" => {
                vec![json!({ "refused": { "status": 409, "message": "Another computer has it" } })]
            }
            Happens::Start(_, item) => vec![task(item["id"].as_str().unwrap(), "hang")],
            Happens::Result(..) => vec![json!({ "done": null })],
            Happens::Stop => vec![],
        })
        .await;
        let item =
            |id: &str, waited: bool| json!({ "id": id, "kind": "generation", "waited": waited });
        let offer = |items: &[Value]| {
            *set.server.offered.lock().unwrap() = json!({ "items": items, "pausedUntil": null });
        };
        offer(&[
            item("taken", false),
            item("a", false),
            item("b", false),
            item("c", false),
            item("asked", true),
        ]);
        let (ready, server) = watch::channel(None);
        let (work, jobs) = (
            Arc::new(Work::default()),
            Arc::new(BackgroundJobs::default()),
        );
        let following = tokio::spawn({
            let (work, backend, flows, jobs) = (
                work.clone(),
                set.backend.clone(),
                set.flows.clone(),
                jobs.clone(),
            );
            async move { work.follow(&backend, &flows, &jobs, server).await }
        });
        sleep(Duration::from_millis(200)).await;
        assert!(
            set.server.asked.lock().unwrap().is_empty(),
            "signed out, it asks nothing"
        );
        ready.send_replace(Some("here".into()));
        set.logged("asked in").await;
        // The one the student waits for goes first; the one another computer has leaves its place.
        let first = set.server.asked.lock().unwrap()[..3].concat();
        assert!(
            first.contains("asked") && first.contains("taken"),
            "{first}"
        );
        offer(&[item("a", false), item("b", false), item("c", false)]);
        set.logged("a in").await;
        set.logged("b in").await;
        sleep(Duration::from_millis(300)).await;
        assert_eq!(
            set.server.asked("start agent-work {\"id\":\"c\""),
            0,
            "no room yet"
        );
        assert_eq!(set.flows.running().len(), 3);
        assert_eq!(
            set.flows.running()[0].args["kind"],
            "generation",
            "its whole item"
        );

        // They run, and a test run can begin at once; while it lasts none starts.
        let mut paused = timeout(Duration::from_secs(1), jobs.pause_lock())
            .await
            .unwrap();
        *paused = true;
        drop(paused);
        assert_eq!(jobs.status(Job::Studyaid, 0).state, JobState::Paused);
        let a = set
            .flows
            .running()
            .into_iter()
            .find(|flow| flow.args["id"] == "a")
            .unwrap();
        offer(&[item("c", false)]);
        set.flows.stop(a.id);
        while set.changed.recv().await.unwrap().len() != 2 {}
        sleep(Duration::from_millis(300)).await;
        assert_eq!(set.server.asked("start agent-work {\"id\":\"c\""), 0);
        *jobs.pause_lock().await = false;
        jobs.retry_now(Job::Studyaid);
        set.logged("c in").await;
        following.abort();
    });
}
