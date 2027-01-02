//! RNF-05, RNF-09, RNF-11: a fake run whose errors carry amounts, a note's text, keys, an OAuth code and emails
//! leaves none of them in the log. The logger formats like the log file (`logging::redact`) and keeps the lines.

#![allow(clippy::disallowed_methods)]

mod common;

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use common::FakeSecrets;
use log::{Level, LevelFilter, Log, Metadata, Record};
use nexus_lib::adapters::homefund_email::EmailWebhook;
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::core::command::Command;
use nexus_lib::core::registry::ModuleRegistry;
use nexus_lib::logging::redact;
use nexus_lib::modules::homefund::gmail::{self, Progress};
use nexus_lib::modules::nodex;
use nexus_lib::ports::PortError;
use nexus_lib::ports::mail::{Email, Mailbox};
use serde_json::json;
use tauri::async_runtime::block_on;

const EMAIL: &str = "wilson@example.com";
const NOTE: &str = "Keychron K2";
const PIN: &str = "hunter2";
const OAUTH_CODE: &str = "4/0AeanS0bX";
const TOKEN: &str = "jwt-session-1";

/// What would reach `nexus.log`.
static LINES: Mutex<Vec<String>> = Mutex::new(Vec::new());

struct FileLike;

impl Log for FileLike {
    fn enabled(&self, metadata: &Metadata) -> bool {
        metadata.level() <= Level::Info
    }
    fn log(&self, record: &Record) {
        let line = format!("{} {}", record.level(), redact(&record.args().to_string()));
        LINES.lock().unwrap().push(line);
    }
    fn flush(&self) {}
}

/// Gmail lists one message and fails to read it with an error that echoes everything a server could echo.
struct LeakyGmail;

#[async_trait]
impl Mailbox for LeakyGmail {
    async fn search(&self, _: &str) -> Result<Vec<String>, PortError> {
        Ok(vec!["18c0bold".into()])
    }
    async fn read(&self, _: &str) -> Result<Email, PortError> {
        Err(PortError::Failed(format!(
            "google: error sending request for url (https://gmail.googleapis.com/gmail/v1/users/me/messages\
             ?q=from%3A{}&code={OAUTH_CODE}); Bearer {TOKEN}; refresh_token={OAUTH_CODE} for {EMAIL}: \
             Pagaste $500 y $52.300 (41000 COP)",
            EMAIL.replace('@', "%40"),
        )))
    }
}

#[test]
fn a_fake_run_logs_no_secrets() {
    log::set_logger(&FileLike).unwrap();
    log::set_max_level(LevelFilter::Info);

    // The Gmail reader skips the message and logs why.
    block_on(async {
        let config = SupabaseConfig {
            url: "http://127.0.0.1:9".into(),
            publishable_key: "sb_publishable_test".into(),
        };
        let auth = Arc::new(SupabaseAuth::new(config, Arc::new(FakeSecrets::default())));
        let inbox = EmailWebhook::new("http://127.0.0.1:9/homefund", auth);
        let mut progress = Progress::default();
        let mailboxes: [(&str, &dyn Mailbox); 1] = [("ana@example.com", &LeakyGmail)];
        let sent = gmail::forward_all(&mailboxes, &inbox, &mut progress, 1_765_300_600).await;
        assert_eq!(sent.unwrap(), 0);
    });

    // A card refused by its schema, logged as `confirm` logs it: the message must not quote the value.
    let mut registry = ModuleRegistry::default();
    registry.register(nodex::spec(nodex::DEFAULT_RULES.into()));
    for payload in [
        json!({ "value": "x", "label": format!("{PIN}\nPIN"), "note": "Wifi" }),
        json!({ "value": "x", "label": "PIN", "note": "Wifi", "folder": [NOTE] }),
    ] {
        let command = Command::new(nodex::ID, "save_secret", payload);
        let e = registry.card(command.into()).unwrap_err();
        log::warn!("confirm nodex.save_secret refused: {e}");
    }

    let log = LINES.lock().unwrap().join("\n");
    assert!(log.contains("gmail: skipped a message"), "{log}");
    assert_eq!(
        log.matches("confirm nodex.save_secret refused").count(),
        2,
        "{log}"
    );
    for secret in [
        EMAIL, "%40", NOTE, PIN, OAUTH_CODE, TOKEN, "$500", "52.300", "41000",
    ] {
        assert!(!log.contains(secret), "{secret} in the log:\n{log}");
    }
}
