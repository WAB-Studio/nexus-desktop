//! Chaos (RF-39, RF-09, RNF-07): the test MCP's scenarios combined, against the same fakes it uses. Whatever fails
//! and however often, nothing confirmed is lost or applied twice (each command id reaches its app once), a user
//! command is never sent behind the person's back, and the meetings' background job drains once the services
//! return, across a restart in the middle.

#![allow(clippy::disallowed_methods)]

#[path = "../common/mod.rs"]
mod common;
mod harness;
mod meetings;

use std::collections::BTreeMap;

use futures_util::future::join_all;
use nexus_lib::core::command::Command;
use nexus_lib::core::outbox::CommandStatus;
use nexus_lib::modules::homefund::HomeFundConnector;
use nexus_lib::ports::{ModuleConnector, PortError, Store};
use serde_json::json;
use uuid::Uuid;

use harness::{Chaos, run, statuses};

fn expense(cents: i64) -> Command {
    // Whole as HomeFund's contract wants it: the fakes check every call against it.
    let payload = json!({
        "description": "Test market",
        "amountCents": cents,
        "fromAccountId": "a000000-0000-4000-8000-000000000001",
        "occurredAt": "2026-12-09",
    });
    Command::new("homefund", "expense", payload)
}

fn once_each(commands: &[Command]) -> BTreeMap<Uuid, usize> {
    commands.iter().map(|c| (c.id, 1)).collect()
}

#[test]
fn homefund_down_with_a_full_queue_then_flapping() {
    run(async {
        let chaos = Chaos::start().await;
        let store = chaos.open_store();
        let outbox = chaos.outbox(&store);

        // HomeFund down: every confirmed expense fails and is kept; Nodex, up, takes its note at once.
        chaos.scenario("homefund_down").await;
        let queued: Vec<Command> = (1..=30).map(|i| expense(i * 100)).collect();
        for command in &queued {
            let sent = outbox.confirm(command).await;
            assert!(matches!(sent, Err(PortError::Unavailable(_))), "{sent:?}");
        }
        let note = Command::new("nodex", "note", json!({ "title": "t", "body": "b" }));
        outbox.confirm(&note).await.unwrap();
        assert_eq!(statuses(&store).await.len(), 31);
        assert!(
            chaos
                .applied("homefund", "record_movement")
                .await
                .is_empty()
        );

        // Back up: nothing is resent behind the person's back (RF-39).
        chaos.scenario("fake").await;
        assert!(
            chaos
                .applied("homefund", "record_movement")
                .await
                .is_empty()
        );

        // Retry on every card at once, each pressed twice: each command id lands once.
        let retries = queued.iter().chain(&queued).map(|c| outbox.confirm(c));
        assert!(join_all(retries).await.iter().all(Result::is_ok));
        let mut expected = once_each(&queued);
        assert_eq!(chaos.applied("homefund", "record_movement").await, expected);

        // The network flaps: a card confirmed in each state, and Retry pressed on everything failed after each flip.
        let mut failed: Vec<Command> = Vec::new();
        for round in 0..8 {
            let up = round % 2 == 1;
            chaos.scenario(if up { "fake" } else { "offline" }).await;
            let command = expense(10_000 + round);
            failed.push(command);
            let mut still = Vec::new();
            for command in failed {
                expected.insert(command.id, 1);
                match outbox.confirm(&command).await {
                    Ok(()) => assert!(up),
                    Err(PortError::Unavailable(_)) => {
                        assert!(!up);
                        still.push(command);
                    }
                    Err(e) => panic!("{e}"),
                }
            }
            failed = still;
        }
        assert!(failed.is_empty());
        assert_eq!(chaos.applied("homefund", "record_movement").await, expected);
        assert_eq!(
            chaos.applied("nodex", "write_note").await,
            once_each(&[note])
        );
        let all = statuses(&store).await;
        assert_eq!(all.len(), expected.len() + 1);
        assert!(all.iter().all(|s| *s == CommandStatus::Sent));
    });
}

#[test]
fn a_restart_in_the_middle_of_a_send_keeps_the_command() {
    run(async {
        let chaos = Chaos::start().await;
        let store = chaos.open_store();
        let outbox = chaos.outbox(&store);
        let command = expense(41_000);
        // The send reached HomeFund, then the process died before the outbox wrote it down.
        store.push_outbox(&command).await.unwrap();
        HomeFundConnector::new(chaos.mcp.clone())
            .execute(&command)
            .await
            .unwrap();
        drop((outbox, store));

        // Reloaded: the command is kept, as failed, and Retry sends the same id, which HomeFund applies once.
        let store = chaos.open_store();
        assert_eq!(statuses(&store).await, [CommandStatus::Failed]);
        let outbox = chaos.outbox(&store);
        outbox.confirm(&command).await.unwrap();
        outbox.confirm(&command).await.unwrap();
        let reached = chaos.applied("homefund", "record_movement").await;
        assert_eq!(reached.keys().collect::<Vec<_>>(), [&command.id]);
        assert_eq!(statuses(&store).await, [CommandStatus::Sent]);
    });
}
