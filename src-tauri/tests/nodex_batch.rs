//! Test plan, flow 16 (RF-70): one phrase proposes several Nodex notes as one card; nothing is written until Enter,
//! then each note is written once, as its own command; a note Nodex refuses doesn't stop the others, and
//! Retry writes only what is left. A note's text can be lines of the pasted text, named by range and copied word for
//! word by Nexus (RF-49).

mod common;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};

use async_trait::async_trait;
use nexus_lib::core::command::{Command, Draft};
use nexus_lib::core::module::{FieldFormat, ModuleSpec};
use nexus_lib::core::outbox::{CommandStatus, Outbox};
use nexus_lib::core::propose::{BarReply, ProposeError, propose};
use nexus_lib::core::registry::CommandError;
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::modules::nodex;
use nexus_lib::ports::{Image, Interpretation, Interpreter, ModuleConnector, PortError, Store};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

struct FakeInterpreter(Command);

#[async_trait]
impl Interpreter for FakeInterpreter {
    async fn interpret(
        &self,
        _: &str,
        _: Option<&Image>,
        _: Option<&Draft>,
        _: &[ModuleSpec],
        _: bool,
        _: &(dyn for<'a> Fn(&'a str) + Send + Sync),
    ) -> Result<Interpretation, PortError> {
        Ok(Interpretation::Command(self.0.clone().into()))
    }
}

/// Nodex: refuses the note titled "Doc 2" the first time, takes everything else.
#[derive(Default)]
struct FakeNodex {
    written: Mutex<Vec<String>>,
    refused: AtomicBool,
}

#[async_trait]
impl ModuleConnector for FakeNodex {
    fn module(&self) -> &'static str {
        nodex::ID
    }

    async fn execute(&self, command: &Command) -> Result<Value, PortError> {
        assert_eq!(command.action, "note");
        let title = command.payload["title"].as_str().unwrap().to_string();
        if title == "Doc 2" && !self.refused.swap(true, Ordering::SeqCst) {
            return Err(PortError::Failed("a note with that title exists".into()));
        }
        self.written.lock().unwrap().push(title);
        Ok(json!({ "status": "created" }))
    }

    fn parts(&self, command: &Command) -> Option<Vec<(String, Command)>> {
        nodex::parts(command)
    }
}

#[test]
fn a_batch_of_notes_is_written_once_each_after_the_yes() {
    let mut registry = ModuleRegistry::default();
    registry.register(nodex::spec(nodex::DEFAULT_RULES.into()));
    let registry = RwLock::new(registry);
    let note = |n: u32| {
        let (title, body) = (format!("Doc {n}"), format!("Summary {n}."));
        json!({ "title": title, "folder": "TechSed/Corresur", "body": body })
    };
    let notes: Vec<_> = (1..=3).map(note).collect();
    let batch = Command::new(nodex::ID, "notes", json!({ "notes": notes }));
    let store = common::temp_store();
    let outbox = Outbox::new(store.clone());
    let nodex = Arc::new(FakeNodex::default());
    outbox.connect(nodex.clone());

    block_on(async {
        let reply = propose(
            "una nota por documento en TechSed › Corresur",
            None,
            None,
            None,
            None,
            &FakeInterpreter(batch.clone()),
            &registry,
            &|_| {},
        )
        .await;
        let Ok(BarReply::Card { card }) = reply else {
            panic!("expected a card: {reply:?}");
        };
        assert_eq!(card.formats["notes"], FieldFormat::Batch);
        assert_eq!(card.fields[0].value.as_array().unwrap().len(), 3);
        // Proposed, not written.
        assert!(nodex.written.lock().unwrap().is_empty());
        assert!(store.history().await.unwrap().is_empty());

        // Enter: Nodex refuses one; the others still go, and the error names it.
        let Err(PortError::Failed(detail)) = outbox.confirm_card(&card.command).await else {
            panic!("expected the refused note");
        };
        assert!(detail.contains("Doc 2"), "{detail}");
        assert_eq!(*nodex.written.lock().unwrap(), ["Doc 1", "Doc 3"]);

        // Retry: only the refused one; another Enter writes nothing more.
        outbox.confirm_card(&card.command).await.unwrap();
        outbox.confirm_card(&card.command).await.unwrap();
        assert_eq!(*nodex.written.lock().unwrap(), ["Doc 1", "Doc 3", "Doc 2"]);
        let history = store.history().await.unwrap();
        assert_eq!(history.len(), 3);
        for entry in history {
            assert_eq!(entry.status, CommandStatus::Sent);
            assert_eq!(entry.command.action, "note");
        }
    });

    // Two notes with one title would share one id: refused before any card.
    let twice = json!({ "notes": [
        { "title": "Doc", "folder": "", "body": "a" },
        { "title": "doc ", "folder": "", "body": "b" }
    ] });
    let reply = block_on(propose(
        "dos notas",
        None,
        None,
        None,
        None,
        &FakeInterpreter(Command::new(nodex::ID, "notes", twice)),
        &registry,
        &|_| {},
    ));
    assert!(reply.is_err());
}

#[test]
fn line_ranges_of_the_pasted_text_are_copied_word_for_word() {
    let mut registry = ModuleRegistry::default();
    registry.register(nodex::spec(nodex::DEFAULT_RULES.into()));
    let registry = RwLock::new(registry);
    let pasted = "# Doc 1\r\nFirst  line, as it is.\n\n# Doc 2\nSecond.\nThird.";
    let ask = |notes: Value| {
        let batch = Command::new(nodex::ID, "notes", json!({ "notes": notes }));
        block_on(propose(
            "una nota por documento",
            None,
            Some(pasted),
            None,
            None,
            &FakeInterpreter(batch),
            &registry,
            &|_| {},
        ))
    };

    let reply = ask(json!([
        { "title": "Doc 1", "folder": "", "body": "", "body_lines": [{ "from": 1, "to": 2 }] },
        { "title": "Doc 2", "folder": "", "body": "Intro.", "body_lines": [{ "from": 5, "to": 6 }, { "from": 4, "to": 4 }] }
    ]));
    let Ok(BarReply::Card { card }) = reply else {
        panic!("expected a card: {reply:?}");
    };
    assert_eq!(
        card.command.payload["notes"],
        json!([
            { "title": "Doc 1", "folder": "", "body": "# Doc 1\nFirst  line, as it is." },
            { "title": "Doc 2", "folder": "", "body": "Intro.\n\nSecond.\nThird.\n# Doc 2" }
        ])
    );

    // Past the text's 6 lines, or an empty range: refused, never an empty note.
    for range in [json!({ "from": 5, "to": 7 }), json!({ "from": 3, "to": 2 })] {
        let reply =
            ask(json!([{ "title": "Doc", "folder": "", "body": "", "body_lines": [range] }]));
        assert!(
            matches!(
                reply,
                Err(ProposeError::Invalid(CommandError::Refused {
                    code: "bar.errors.pasted_lines",
                    ..
                }))
            ),
            "{reply:?}"
        );
    }
}
