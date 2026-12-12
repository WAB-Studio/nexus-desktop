//! RF-66: the encrypted backup to Google Drive, against the fake Drive. A copy opens only with its phrase, holds the
//! store, settings and rules and no secret, and restoring it puts them back; a wrong phrase changes nothing.

mod common;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use common::FakeSecrets;
use nexus_lib::adapters::store::{self, SqlCipherStore};
use nexus_lib::modules::backup::archive::{self, Unpacked};
use nexus_lib::modules::backup::job::{self, Run};
use nexus_lib::modules::backup::keys::Secret;
use nexus_lib::modules::backup::{BackupError, restore};
use nexus_lib::ports::{InboxNotes, SecretStore};
use nexus_lib::testing::fakes::drive::FakeDrive;
use rusqlite::Connection;
use tauri::async_runtime::block_on;

const SETTINGS: &str = r#"{ "language": "es", "backup": { "audio": false } }"#;
const RULES: &str = "Gastos de comida van a Comida.";
const DEEPGRAM_KEY: &str = "dg-secret-0123456789";
const DRIVE_TOKEN: &str = "drive-refresh-secret-abcdef";

struct Pc {
    config: PathBuf,
    data: PathBuf,
    secrets: Arc<FakeSecrets>,
    store: Option<Arc<SqlCipherStore>>,
}

impl Pc {
    fn new() -> Self {
        let base = std::env::temp_dir().join(format!("nexus-backup-{}", uuid::Uuid::new_v4()));
        let (config, data) = (base.join("config"), base.join("data"));
        fs::create_dir_all(config.join("rules/homefund")).unwrap();
        fs::create_dir_all(&data).unwrap();
        fs::write(config.join("settings.json"), SETTINGS).unwrap();
        fs::write(config.join("rules/homefund/rules.md"), RULES).unwrap();
        let secrets = Arc::new(FakeSecrets::default());
        secrets.set("deepgram.key", DEEPGRAM_KEY).unwrap();
        secrets.set("google.drive", DRIVE_TOKEN).unwrap();
        let store =
            SqlCipherStore::open(&data.join(restore::STORE_FILE), secrets.as_ref()).unwrap();
        store.add_note("kept", "Kept", "In the copy").unwrap();
        store
            .keep_view("inbox", &serde_json::json!([{ "id": "cached" }]))
            .unwrap();
        Self {
            config,
            data,
            secrets,
            store: Some(Arc::new(store)),
        }
    }

    fn store(&self) -> &Arc<SqlCipherStore> {
        self.store.as_ref().unwrap()
    }

    /// A run to a fake Drive; the copy's phrase and the Drive.
    fn back_up(&self) -> (Vec<String>, Arc<FakeDrive>) {
        let secret = Secret::new().unwrap();
        let drive = Arc::new(FakeDrive::default());
        let run = Run {
            drive: drive.clone(),
            store: self.store().clone(),
            config: self.config.clone(),
            data: self.data.clone(),
            app_version: "0.1.21".into(),
            recipient: secret.recipient(),
            audio: false,
            today: chrono::Local::now().date_naive(),
        };
        let size = block_on(job::run(&run)).unwrap();
        assert!(size > 0);
        (secret.phrase(true), drive)
    }

    fn files(&self) -> Vec<(PathBuf, Vec<u8>)> {
        [
            self.data.join(restore::STORE_FILE),
            self.config.join("settings.json"),
            self.config.join("rules/homefund/rules.md"),
        ]
        .into_iter()
        .map(|path| (path.clone(), fs::read(path).unwrap()))
        .collect()
    }
}

fn copy(drive: &FakeDrive) -> Vec<u8> {
    let copies = block_on(job::copies(drive)).unwrap();
    assert_eq!(copies.len(), 1);
    block_on(nexus_lib::ports::backup::BackupDrive::download(
        drive,
        &copies[0].id,
    ))
    .unwrap()
}

fn unpack(drive: &FakeDrive, phrase: &str) -> Result<Unpacked, BackupError> {
    archive::unpack(&copy(drive), &Secret::from_phrase(phrase)?)
}

/// The copy's store, opened with the key in its manifest.
fn copied_store(copy: &Unpacked, dir: &Path) -> Connection {
    let path = dir.join("copied-store.db");
    fs::write(&path, &copy.files[archive::STORE]).unwrap();
    let conn = Connection::open(path).unwrap();
    conn.execute_batch(&format!("PRAGMA key = \"x'{}'\";", copy.manifest.store_key))
        .unwrap();
    conn
}

#[test]
fn a_copy_opens_with_its_phrase_and_holds_store_settings_and_rules() {
    let pc = Pc::new();
    let (phrase, drive) = pc.back_up();
    // Typed back in capitals and on several lines, as a person might.
    let typed = phrase.join("\n").to_uppercase();
    let copy = unpack(&drive, &typed).unwrap();
    assert_eq!(copy.manifest.format, 1);
    assert_eq!(copy.manifest.store_migration, store::migrations());
    assert_eq!(copy.files["settings.json"], SETTINGS.as_bytes());
    assert_eq!(copy.files["rules/homefund/rules.md"], RULES.as_bytes());
    let conn = copied_store(&copy, &pc.data);
    let body: String = conn
        .query_row(
            "SELECT body FROM inbox_notes WHERE kind = 'kept'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(body, "In the copy");
}

#[test]
fn restoring_with_the_right_phrase_puts_the_copy_back() {
    let mut pc = Pc::new();
    let (phrase, drive) = pc.back_up();
    let copied = pc.files();
    // Changed after the copy: the restore takes it back.
    pc.store()
        .add_note("later", "Later", "Not in the copy")
        .unwrap();
    fs::write(pc.config.join("settings.json"), r#"{ "language": "en" }"#).unwrap();
    fs::write(pc.config.join("rules/homefund/rules.md"), "edited").unwrap();

    let copy = unpack(&drive, &phrase.join(" ")).unwrap();
    let key = pc.secrets.get(store::KEY_NAME).unwrap().unwrap();
    restore::stage(&copy, &pc.data, &key, store::migrations()).unwrap();
    // As at the next start: the store is closed before the copy goes in.
    pc.store = None;
    assert!(restore::apply(&pc.data, &pc.config).unwrap());

    let restored = pc.files();
    assert_eq!(restored[1], copied[1]);
    assert_eq!(restored[2], copied[2]);
    let store = SqlCipherStore::open(&pc.data.join(restore::STORE_FILE), pc.secrets.as_ref())
        .expect("the restored store opens with this PC's key");
    let kinds: Vec<String> = store.notes().unwrap().into_iter().map(|n| n.kind).collect();
    assert_eq!(kinds, ["kept"]);
    assert!(!restore::apply(&pc.data, &pc.config).unwrap());
}

#[test]
fn a_wrong_phrase_changes_nothing() {
    let pc = Pc::new();
    let (_, drive) = pc.back_up();
    let before = pc.files();
    let other = Secret::new().unwrap().phrase(false).join(" ");
    assert!(matches!(
        unpack(&drive, &other),
        Err(BackupError::WrongPhrase)
    ));
    assert!(matches!(
        unpack(&drive, "not a phrase at all"),
        Err(BackupError::WrongPhrase)
    ));
    assert!(!restore::apply(&pc.data, &pc.config).unwrap());
    assert_eq!(pc.files(), before);
}

#[test]
fn a_copy_holds_no_secret_and_no_kept_views() {
    let pc = Pc::new();
    let (phrase, drive) = pc.back_up();
    let copy = unpack(&drive, &phrase.join(" ")).unwrap();
    let store_key = pc.secrets.get(store::KEY_NAME).unwrap().unwrap();
    assert_ne!(copy.manifest.store_key, store_key);
    let secrets = [DEEPGRAM_KEY, DRIVE_TOKEN, store_key.as_str()];
    let manifest = serde_json::to_string(&copy.manifest).unwrap();
    let texts = copy
        .files
        .iter()
        .filter(|(name, _)| name.as_str() != archive::STORE)
        .map(|(_, bytes)| String::from_utf8_lossy(bytes).into_owned())
        .chain([manifest]);
    for text in texts {
        assert!(secrets.iter().all(|s| !text.contains(s)));
    }

    let conn = copied_store(&copy, &pc.data);
    let views: i64 = conn
        .query_row("SELECT count(*) FROM view_cache", [], |r| r.get(0))
        .unwrap();
    assert_eq!(views, 0);
    let tables: Vec<String> = conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    for table in tables {
        let mut stmt = conn.prepare(&format!("SELECT * FROM \"{table}\"")).unwrap();
        let columns = stmt.column_count();
        let mut rows = stmt.query([]).unwrap();
        while let Some(row) = rows.next().unwrap() {
            for i in 0..columns {
                let value = match row.get_ref(i).unwrap() {
                    rusqlite::types::ValueRef::Text(t) | rusqlite::types::ValueRef::Blob(t) => {
                        String::from_utf8_lossy(t).into_owned()
                    }
                    _ => continue,
                };
                assert!(secrets.iter().all(|s| !value.contains(s)), "{table}");
            }
        }
    }
}
