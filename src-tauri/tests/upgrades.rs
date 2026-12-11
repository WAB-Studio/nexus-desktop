//! RNF-06, RNF-14, RF-40: the database, the credential store's entries and settings.json of every released
//! version upgrade to this one with nothing lost. Each old database is built by replaying the migrations its tag
//! shipped (`fixtures/upgrades/migrations.json`, written by `extract.mjs` from `git show <tag>:...`).

mod common;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use common::FakeSecrets;
use nexus_lib::adapters::google::Gmail;
use nexus_lib::adapters::store::SqlCipherStore;
use nexus_lib::core::outbox::CommandStatus;
use nexus_lib::core::settings::{AfterMeeting, Effort, Language, MeetingsSettings, Settings};
use nexus_lib::ports::activity::ActivityStore;
use nexus_lib::ports::meeting_store::MeetingStore;
use nexus_lib::ports::{SecretStore, Store};
use rusqlite::types::Value;
use rusqlite::{Connection, params};
use rusqlite_migration::{M, Migrations};
use serde::Deserialize;
use serde_json::json;
use tauri::async_runtime::block_on;
use uuid::Uuid;

const STORE_KEY: &str = "7f3c9a0d5e1b2c4f6a8d0e2f4b6c8a0e1d3f5b7c9e0a2c4e6f8b0d2f4a6c8e0a";
const MEETING: &str = "5F0C2A9E-3B1D-4E8A-9C77-2D4B6E8F0A13";
const AT: &str = "2026-12-03T14:01:00.000Z";
/// Every entry a released version keeps in the credential store, in the shape it writes them.
const SECRETS: &[(&str, &str)] = &[
    ("store-key", STORE_KEY),
    (
        "google.gmail",
        r#"{"address":"ana@example.com","refresh_token":"1//fake-refresh"}"#,
    ),
    (
        "supabase.session",
        r#"{"access_token":"fake.jwt","refresh_token":"fake-refresh","expires_at":1765000000,"email":"ana@example.com"}"#,
    ),
    ("deepgram.key", "fake-deepgram-key"),
];

#[derive(Deserialize)]
struct Fixture {
    sql: Vec<String>,
    versions: BTreeMap<String, Vec<usize>>,
}

impl Fixture {
    fn load() -> Self {
        serde_json::from_str(include_str!("fixtures/upgrades/migrations.json")).unwrap()
    }

    fn migrations(&self, tag: &str) -> Vec<&str> {
        self.versions[tag]
            .iter()
            .map(|&i| self.sql[i].as_str())
            .collect()
    }
}

/// A table's columns and rows, in rowid order.
#[derive(Debug, PartialEq)]
struct Table {
    columns: Vec<String>,
    rows: Vec<Vec<Value>>,
}

#[test]
fn every_released_database_upgrades_with_nothing_lost() {
    let fixture = Fixture::load();
    let fresh = schema(&open_raw(&fresh_db(), STORE_KEY));
    for tag in fixture.versions.keys() {
        let path = temp_dir(tag).join("nexus.db");
        let old = old_db(&path, &fixture.migrations(tag));
        fill(&old);
        let before = snapshot(&old);
        drop(old);

        let secrets = Arc::new(secrets());
        let store = SqlCipherStore::open(&path, secrets.as_ref())
            .unwrap_or_else(|e| panic!("{tag}: the upgrade failed: {e}"));
        assert_reads_through_the_app(tag, &store, &before);
        drop(store);
        for (key, value) in SECRETS {
            let kept = secrets.get(key).unwrap();
            assert_eq!(kept.as_deref(), Some(*value), "{tag}: {key} changed");
        }
        // RF-14: the one account of before joins the list of accounts with its token.
        let gmail = Gmail::new(secrets.clone());
        assert_eq!(gmail.addresses().unwrap(), ["ana@example.com"], "{tag}");
        assert!(secrets.get("google.gmail").unwrap().is_none(), "{tag}");
        assert!(
            secrets
                .get("google.gmail.ana@example.com")
                .unwrap()
                .is_some(),
            "{tag}"
        );

        let upgraded = open_raw(&path, STORE_KEY);
        assert_eq!(
            schema(&upgraded),
            fresh,
            "{tag}: the upgraded schema differs from a new one"
        );
        for (name, old) in &before {
            if name == "queue" {
                // RF-38: no free-text queue; migration 3 drops it by Wilson's decision.
                continue;
            }
            let mut expected = old.rows.clone();
            if name == "commands" {
                // RF-39: what an older version left waiting was never sent, so it shows failed.
                let status = old.columns.iter().position(|c| c == "status").unwrap();
                for row in &mut expected {
                    if matches!(&row[status], Value::Text(s) if s == "pending" || s == "discarded")
                    {
                        row[status] = Value::Text("failed".into());
                    }
                }
            }
            assert_eq!(
                read(&upgraded, name, &old.columns).rows,
                expected,
                "{tag}: {name}"
            );
        }
    }
}

#[test]
fn a_failed_migration_rolls_back_and_the_old_version_still_opens() {
    let fixture = Fixture::load();
    let oldest = fixture.versions.keys().find(|t| *t == "v0.1.0").unwrap();
    let path = temp_dir("rollback").join("nexus.db");
    let old = old_db(&path, &fixture.migrations(oldest));
    fill(&old);
    // A table the last migration creates, already there: that migration fails after all the others ran.
    old.execute_batch("CREATE TABLE notified (kind TEXT);")
        .unwrap();
    let before = snapshot(&old);
    drop(old);

    assert!(SqlCipherStore::open(&path, &secrets()).is_err());
    let conn = open_raw(&path, STORE_KEY);
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap();
    assert_eq!(
        version,
        fixture.migrations(oldest).len() as i64,
        "still at the old version"
    );
    assert_eq!(
        snapshot(&conn),
        before,
        "nothing from the migrations that ran is left"
    );
    // The old version opens it as it was.
    let mut conn = conn;
    migrations(&fixture.migrations(oldest))
        .to_latest(&mut conn)
        .unwrap();
    assert_eq!(snapshot(&conn), before);
    // Once the cause is gone, the upgrade goes through.
    conn.execute_batch("DROP TABLE notified;").unwrap();
    drop(conn);
    SqlCipherStore::open(&path, &secrets()).unwrap();
}

#[test]
fn settings_of_every_released_version_still_load() {
    let picked = |meetings| Settings {
        modules: BTreeMap::from([("meetings".into(), true), ("nodex".into(), false)]),
        shortcut: Some("Ctrl+Shift+K".into()),
        language: Language::Es,
        accent: Some("#ff8800".into()),
        claude_model: Some("claude-sonnet-5-5".into()),
        whisper_model: Some("base".into()),
        meetings,
        ..Settings::default()
    };
    let base = r##""modules": { "meetings": true, "nodex": false },
  "shortcut": "Ctrl+Shift+K",
  "language": "es",
  "accent": "#ff8800",
  "claudeModel": "claude-sonnet-5-5",
  "whisperModel": "base""##;
    let versions = [
        // v0.1.0 to v0.1.9: no Meetings settings.
        (format!("{{\n  {base}\n}}"), MeetingsSettings::default()),
        // v0.1.10 to v0.1.13: no "Suggest labels".
        (
            format!(
                r#"{{
  {base},
  "meetings": {{ "language": "en", "summaryModel": null, "summaryEffort": "medium", "afterMeeting": "ask" }}
}}"#
            ),
            MeetingsSettings {
                language: Some("en".into()),
                summary_effort: Effort::Medium,
                after_meeting: AfterMeeting::Ask,
                ..MeetingsSettings::default()
            },
        ),
        // v0.1.14 and v0.1.15.
        (
            format!(
                r#"{{
  {base},
  "meetings": {{ "language": null, "summaryModel": "claude-fable-5-2", "summaryEffort": "low",
    "afterMeeting": "transcribe_only", "suggestLabels": false }}
}}"#
            ),
            MeetingsSettings {
                summary_model: Some("claude-fable-5-2".into()),
                summary_effort: Effort::Low,
                after_meeting: AfterMeeting::TranscribeOnly,
                suggest_labels: false,
                ..MeetingsSettings::default()
            },
        ),
    ];
    let dir = temp_dir("settings");
    for (i, (text, meetings)) in versions.into_iter().enumerate() {
        let path = dir.join(format!("settings-{i}.json"));
        std::fs::write(&path, text).unwrap();
        assert_eq!(
            Settings::load(&path),
            Some(picked(meetings)),
            "settings {i}"
        );
    }
}

/// What the person sees after the update: the history, TimeLog's events and the meetings.
fn assert_reads_through_the_app(
    tag: &str,
    store: &SqlCipherStore,
    before: &BTreeMap<String, Table>,
) {
    let history = block_on(store.history()).unwrap();
    assert_eq!(history.len(), 4, "{tag}");
    let sent = history
        .iter()
        .find(|h| h.command.id == Uuid::from_u128(1))
        .unwrap();
    assert_eq!(sent.status, CommandStatus::Sent, "{tag}");
    assert_eq!(sent.command.payload["description"], "Almuerzo", "{tag}");
    assert!(
        history[..3]
            .iter()
            .all(|h| h.status == CommandStatus::Failed),
        "{tag}"
    );

    let day = UNIX_EPOCH + Duration::from_millis(1_764_770_000_000);
    let events = store.between(day, day + Duration::from_secs(3600)).unwrap();
    assert_eq!(events.len(), 2, "{tag}");

    if before.contains_key("meetings") {
        let listed = store.list().unwrap();
        assert_eq!(listed.len(), 1, "{tag}");
        assert_eq!(
            listed[0].title.as_deref(),
            Some("Revisión de presupuesto"),
            "{tag}"
        );
        assert_eq!(listed[0].labels, ["techsed"], "{tag}");
        assert_eq!(store.search("enero").unwrap().len(), 1, "{tag}: search");
    }
}

/// Synthetic rows in every table the version has, as that version writes them.
fn fill(conn: &Connection) {
    let labels = column_exists(conn, "commands", "labels");
    // `discarded` existed only with the free-text queue (before v0.1.5).
    let discarded = if table_exists(conn, "queue") {
        "discarded"
    } else {
        "failed"
    };
    for (i, (module, status)) in [
        ("homefund", "sent"),
        ("nodex", "failed"),
        ("wordbook", "pending"),
        ("homefund", discarded),
    ]
    .into_iter()
    .enumerate()
    {
        let payload =
            json!({ "amountCents": 4_500_000, "currency": "COP", "description": "Almuerzo" });
        conn.execute(
            "INSERT INTO commands (id, module, action, payload, status, saved_at) VALUES (?1, ?2, 'expense', ?3, ?4, ?5)",
            params![Uuid::from_u128(i as u128 + 1), module, payload, status, 1_764_770_000_000 + i as i64],
        )
        .unwrap();
    }
    if labels {
        conn.execute(
            r#"UPDATE commands SET labels = '{"/accountId":"Bancolombia"}' WHERE status = 'sent'"#,
            [],
        )
        .unwrap();
    }
    if table_exists(conn, "queue") {
        conn.execute_batch(
            "INSERT INTO queue (text) VALUES ('gasté 20 mil en taxi'), ('llamar a Juan mañana');",
        )
        .unwrap();
    }
    for (i, app) in [Some("Code.exe"), None].into_iter().enumerate() {
        let start = 1_764_770_000_000 + i as i64 * 600_000;
        conn.execute(
            "INSERT INTO activity (id, start_ms, end_ms, app, title, url) VALUES (?1, ?2, ?3, ?4, 'store.rs', NULL)",
            params![Uuid::from_u128(100 + i as u128), start, start + 600_000, app],
        )
        .unwrap();
    }
    conn.execute(
        "INSERT INTO timelog_uploads (day, uploaded_ms) VALUES ('2026-12-02', 1764770000000)",
        [],
    )
    .unwrap();
    if !table_exists(conn, "meetings") {
        return;
    }
    let person = "0E1F2A3B-4C5D-4E6F-8A9B-0C1D2E3F4A5B";
    let label = "9A8B7C6D-5E4F-4A3B-9C2D-1E0F9A8B7C6D";
    conn.execute_batch(&format!(
        "INSERT INTO meetings (id, context, created_at, duration_ms, language, lifecycle_state, source_profile,
            started_at, title, updated_at)
         VALUES ('{MEETING}', 'Teams · Weekly', '{AT}', 3600000, 'es', 'active', 'multichannel', '{AT}',
            'Revisión de presupuesto', '{AT}');
         INSERT INTO utterances (id, channel, confidence, end_ms, meeting_id, ordinal, speaker_label, start_ms, text)
         VALUES ('{}', 0, 0.98, 4000, '{MEETING}', 0, 'ch0:speaker_0', 0, 'Revisemos el presupuesto de enero'),
                ('{}', 1, 0.91, 9000, '{MEETING}', 1, 'ch1:speaker_0', 4500, 'De acuerdo, lo cierro hoy');
         INSERT INTO people (id, created_at, display_name, is_me, updated_at) VALUES ('{person}', '{AT}', 'Ana', 0, '{AT}');
         INSERT INTO speaker_assignments (meeting_id, speaker_label, person_id, assigned_by, assigned_at)
         VALUES ('{MEETING}', 'ch0:speaker_0', '{person}', 'user', '{AT}');
         INSERT INTO labels (id, parent_id, name, created_at, updated_at) VALUES ('{label}', NULL, 'techsed', '{AT}', '{AT}');
         INSERT INTO meeting_labels (meeting_id, label_id, created_at) VALUES ('{MEETING}', '{label}', '{AT}');
         INSERT INTO terminology_corrections (id, correct_text, created_at, match_mode, meeting_id, label_id, wrong_text)
         VALUES ('{}', 'Corresur', '{AT}', 'whole_word', NULL, '{label}', 'corre sur');",
        Uuid::from_u128(200).to_string().to_uppercase(),
        Uuid::from_u128(201).to_string().to_uppercase(),
        Uuid::from_u128(202).to_string().to_uppercase(),
    ))
    .unwrap();
    if table_exists(conn, "capture_source_changes") {
        conn.execute_batch(&format!(
            "INSERT INTO capture_source_changes (meeting_id, at, channel, device_id, heard, mode, was_hearing)
             VALUES ('{MEETING}', '{AT}', 0, NULL, 'Teams', 'one_program', 'Zoom');"
        ))
        .unwrap();
    }
    if table_exists(conn, "nexus_note_bodies") {
        conn.execute_batch(&format!(
            "INSERT INTO nexus_note_bodies (meeting_id, title, body) VALUES ('{MEETING}', 'Presupuesto', '- Cerrar enero');"
        ))
        .unwrap();
    }
    if table_exists(conn, "notified") {
        conn.execute_batch(
            "INSERT INTO notified (kind, at) VALUES ('meetings.deepgram_key', 1764770000000);",
        )
        .unwrap();
    }
}

fn secrets() -> FakeSecrets {
    let secrets = FakeSecrets::default();
    for (key, value) in SECRETS {
        secrets.set(key, value).unwrap();
    }
    secrets
}

fn migrations<'a>(sql: &[&'a str]) -> Migrations<'a> {
    Migrations::new(sql.iter().map(|s| M::up(s)).collect())
}

/// An old version's database, as its own `SqlCipherStore::open` left it.
fn old_db(path: &Path, sql: &[&str]) -> Connection {
    let mut conn = open_raw(path, STORE_KEY);
    migrations(sql).to_latest(&mut conn).unwrap();
    conn
}

fn fresh_db() -> PathBuf {
    let path = temp_dir("fresh").join("nexus.db");
    SqlCipherStore::open(&path, &secrets()).unwrap();
    path
}

fn open_raw(path: &Path, key: &str) -> Connection {
    let conn = Connection::open(path).unwrap();
    conn.execute_batch(&format!("PRAGMA key = \"x'{key}'\";"))
        .unwrap();
    conn
}

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("nexus-upgrade-{name}-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

/// Every object's definition and the version, to compare an upgraded database with a new one.
fn schema(conn: &Connection) -> (i64, Vec<(String, String, Option<String>)>) {
    let version = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap();
    let mut stmt = conn
        .prepare("SELECT type, name, sql FROM sqlite_master ORDER BY type, name")
        .unwrap();
    let rows = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .unwrap();
    (version, rows.collect::<Result<_, _>>().unwrap())
}

/// Every table's rows; the full-text indexes are derived, so they are checked through search instead.
fn snapshot(conn: &Connection) -> BTreeMap<String, Table> {
    let mut stmt = conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%' AND name NOT LIKE '%fts%'")
        .unwrap();
    let names: Vec<String> = stmt
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    names
        .into_iter()
        .map(|name| {
            let mut info = conn
                .prepare(&format!("SELECT name FROM pragma_table_info('{name}')"))
                .unwrap();
            let columns: Vec<String> = info
                .query_map([], |r| r.get(0))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap();
            let table = read(conn, &name, &columns);
            (name, table)
        })
        .collect()
}

fn read(conn: &Connection, table: &str, columns: &[String]) -> Table {
    let list = columns
        .iter()
        .map(|c| format!("\"{c}\""))
        .collect::<Vec<_>>()
        .join(", ");
    let mut stmt = conn
        .prepare(&format!("SELECT {list} FROM \"{table}\" ORDER BY rowid"))
        .unwrap();
    let rows = stmt
        .query_map([], |r| (0..columns.len()).map(|i| r.get(i)).collect())
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    Table {
        columns: columns.to_vec(),
        rows,
    }
}

fn table_exists(conn: &Connection, table: &str) -> bool {
    let sql = "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?1";
    conn.query_row(sql, [table], |r| r.get::<_, i64>(0))
        .unwrap()
        > 0
}

fn column_exists(conn: &Connection, table: &str, column: &str) -> bool {
    let sql = "SELECT count(*) FROM pragma_table_info(?1) WHERE name = ?2";
    conn.query_row(sql, [table, column], |r| r.get::<_, i64>(0))
        .unwrap()
        > 0
}
