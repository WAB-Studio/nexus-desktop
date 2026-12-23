//! RF-34: what needs the student's Claude. The server says each step and Nexus runs it: nothing is lost with an answer
//! that did not arrive, a page that comes late hears it all, and what is cut says so.

use std::time::Duration;

use nexus_lib::adapters::studyaid::StudyAidError;
use nexus_lib::modules::studyaid::flows::{Cut, FlowInfo, cut_by_quitting};
use nexus_lib::updater::waits_for;
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use tokio::time::sleep;
use uuid::Uuid;

use crate::studyaid_backend::page;
use crate::studyaid_server::{Happens, all, next, set, task};

fn event(event: &str, data: Value) -> Value {
    json!({ "kind": "event", "event": event, "data": data })
}

#[test]
fn a_turn_goes_from_the_click_to_its_end_though_answers_are_lost() {
    block_on(async {
        let mut set = set(|happens| match happens {
            Happens::Start(..) => vec![task("t-1", "answer")],
            Happens::Result("t-1", result) => {
                assert_eq!(result["outcome"]["blocks"], json!(["Hello, Rio"]));
                vec![
                    json!({ "event": "done", "data": { "text": "Hello, Rio" } }),
                    task("t-2", "hang"),
                ]
            }
            Happens::Result(..) => vec![json!({ "done": null })],
            Happens::Stop => vec![],
        })
        .await;
        set.server
            .lost
            .lock()
            .unwrap()
            .extend(["/flows", "/results"]);
        let args = json!({
            "exerciseId": "e",
            "text": "Why?",
            "image": { "mediaType": "image/png", "base64": "AAAA" },
            "documents": [{ "name": "cv.pdf", "base64": "BBBB" }],
        });
        let (channel, mut first) = page();
        let info = set
            .flows
            .run("tutor-turn", args.clone(), channel)
            .await
            .unwrap();
        // Told of without its files, which the server got; and its start, sent twice, is one flow.
        let kept = json!({ "exerciseId": "e", "text": "Why?", "image": { "mediaType": "image/png" }, "documents": [{ "name": "cv.pdf" }] });
        assert_eq!(info.args, kept);
        assert_eq!(set.server.asked(&format!("start tutor-turn {args}")), 2);
        assert_eq!(set.server.flows.lock().unwrap().len(), 1);
        assert_eq!(
            set.changed.recv().await,
            Some(vec!["tutor-turn".to_string()])
        );

        // What the agent writes comes before what the server says of its result, sent until it was taken.
        while next(&mut first).await["event"] != "done" {}
        set.logged("t-2 in").await;
        while set.server.asked("result t-1") < 2 {
            sleep(Duration::from_millis(50)).await;
        }
        // The window opens again: it hears it all, what was written in one piece.
        let (channel, mut late) = page();
        set.flows.watch(info.id, channel).unwrap();
        set.flows.stop(info.id);
        let done = json!({ "kind": "done", "value": null });
        let heard = [
            event("activity", json!({ "step": 1, "tool": null })),
            event("delta", json!({ "text": "Hello, Rio" })),
            event("done", json!({ "text": "Hello, Rio" })),
            event("delta", json!({ "text": "Hmm" })),
            done.clone(),
        ];
        assert_eq!(all(&mut late).await, heard);
        assert_eq!(all(&mut first).await.last(), Some(&done));

        // Over: no page finds it, and the copies nobody goes on with are deleted.
        assert_eq!(set.changed.recv().await, Some(vec![]));
        let (channel, _) = page();
        assert_eq!(
            set.flows.watch(info.id, channel),
            Err(StudyAidError::Failed)
        );
        set.logged("forget old").await;
    });
}

#[test]
fn two_tasks_run_at_once_and_stopping_ends_the_one_left() {
    block_on(async {
        let set = set(|happens| match happens {
            Happens::Start(..) => vec![task("long", "hang"), task("short", "answer")],
            Happens::Result("short", _) => vec![json!({ "event": "short", "data": {} })],
            Happens::Result(_, result) => {
                assert_eq!(result["outcome"], json!({ "kind": "stopped" }));
                vec![
                    json!({ "event": "stopped", "data": {} }),
                    json!({ "done": null }),
                ]
            }
            Happens::Stop => vec![],
        })
        .await;
        let (channel, mut heard) = page();
        let info = set
            .flows
            .run("designer-turn", json!({}), channel)
            .await
            .unwrap();
        while next(&mut heard).await["event"] != "short" {}
        assert_eq!(set.server.asked("result long"), 0);
        set.flows.stop(info.id);
        let done = json!({ "kind": "done", "value": null });
        let end = [event("stopped", json!({})), done];
        assert_eq!(all(&mut heard).await, end);
        // The server knew before its task answered.
        let asked = set.server.asked.lock().unwrap().clone();
        assert_eq!(asked[2..], ["cancel", "result long"]);
    });
}

#[test]
fn a_process_that_dies_fails_its_tasks_and_the_next_one_has_another() {
    block_on(async {
        let set = set(|happens| match happens {
            Happens::Start(_, args) => vec![task(
                args["id"].as_str().unwrap(),
                args["does"].as_str().unwrap(),
            )],
            Happens::Result(_, result) => vec![json!({ "done": result })],
            Happens::Stop => vec![],
        })
        .await;
        let run = async |id: &str, does: &str| {
            let (channel, page) = page();
            let args = json!({ "id": id, "does": does });
            set.flows.run("lookup", args, channel).await.unwrap();
            page
        };
        let mut other = run("other", "hang").await;
        set.logged("other in").await;
        let mut dies = run("dies", "die").await;
        for page in [&mut other, &mut dies] {
            let end = all(page).await.pop().unwrap();
            let outcome = &end["value"]["outcome"];
            assert_eq!(
                (&outcome["kind"], &outcome["code"]),
                (&json!("failed"), &json!("sdk_error"))
            );
        }
        let mut next = run("next", "answer").await;
        let end = all(&mut next).await.pop().unwrap();
        assert_eq!(end["value"]["outcome"]["kind"], "done");
        let log = set.logged("next in").await;
        let process = |id: &str| {
            let line = log
                .lines()
                .find(|line| line.starts_with(&format!("{id} in ")));
            line.unwrap().rsplit(' ').next().unwrap().to_string()
        };
        assert_eq!(process("other"), process("dies"));
        assert_ne!(process("dies"), process("next"));
    });
}

#[test]
fn a_flow_that_is_refused_fails_or_is_cut_says_which() {
    block_on(async {
        let set = set(|happens| match happens {
            Happens::Start("busy", _) => {
                vec![json!({ "refused": { "status": 503, "message": "Claude is resting" } })]
            }
            Happens::Start("fails", _) => vec![
                json!({ "event": "accepted", "data": {} }),
                json!({ "failed": { "status": 503, "message": "It could not be graded" } }),
            ],
            Happens::Start(..) => vec![task("t", "hang")],
            _ => vec![],
        })
        .await;
        let refused = |status, message: &str| StudyAidError::Refused {
            status,
            message: message.into(),
        };
        let (channel, _) = page();
        let busy = set.flows.run("busy", json!({}), channel).await;
        assert_eq!(busy.err(), Some(refused(503, "Claude is resting")));
        assert!(set.flows.under_way().is_empty());

        let failed = |status: u16, message: &str| json!({ "kind": "failed", "code": "refused", "detail": { "status": status, "message": message } });
        let (channel, mut heard) = page();
        set.flows.run("fails", json!({}), channel).await.unwrap();
        let end = [
            event("accepted", json!({})),
            failed(503, "It could not be graded"),
        ];
        assert_eq!(all(&mut heard).await, end);

        let (channel, mut heard) = page();
        let info = set
            .flows
            .run("submission", json!({}), channel)
            .await
            .unwrap();
        assert_eq!(next(&mut heard).await["data"]["text"], "Hmm");
        set.server
            .take(&info.id.to_string(), vec![json!({ "cut": true })]);
        assert_eq!(all(&mut heard).await, [failed(410, "It was cut")]);
        set.logged("t stopped").await;

        // Signed out: it ends here, and Claude with it.
        let (channel, mut heard) = page();
        set.flows
            .run("submission", json!({}), channel)
            .await
            .unwrap();
        next(&mut heard).await;
        set.flows.stop_all();
        assert_eq!(
            all(&mut heard).await,
            [json!({ "kind": "failed", "code": "unreachable" })]
        );
        for _ in 0..100 {
            if std::fs::read_to_string(&set.log)
                .unwrap()
                .matches("t stopped")
                .count()
                == 2
            {
                return;
            }
            sleep(Duration::from_millis(50)).await;
        }
        panic!("its task went on");
    });
}

#[test]
fn quitting_asks_and_an_update_waits_only_for_what_would_be_lost() {
    let flow = |name: &str, background: bool| FlowInfo {
        id: Uuid::new_v4(),
        flow: name.into(),
        args: Value::Null,
        background,
        started_ms: 0,
    };
    assert_eq!(cut_by_quitting(&[]), None);
    let others = [flow("tutor-turn", false), flow("agent-work", true)];
    assert_eq!(cut_by_quitting(&others), None);
    assert_eq!(cut_by_quitting(&[flow("close", false)]), Some(Cut::Close));
    let both = [flow("revision", false), flow("submission", false)];
    assert_eq!(cut_by_quitting(&both), Some(Cut::Submission));

    let (now, days) = (Duration::ZERO, Duration::from_secs(48 * 60 * 60));
    assert!(!waits_for(&[], now));
    assert!(waits_for(&others, now) && waits_for(&others[1..], now));
    assert!(
        waits_for(&others, days),
        "what the student asked for is never cut"
    );
    assert!(
        !waits_for(&others[1..], days),
        "pending work does not put it off for ever"
    );
}
