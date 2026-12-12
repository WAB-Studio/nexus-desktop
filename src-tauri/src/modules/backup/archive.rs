//! One backup copy (RF-66): a zip with `manifest.json`, `store.db` (the store exported under a new random key),
//! `settings.json` and `rules/…`, encrypted with age to the saved public key. Built and read in memory: the zip on
//! disk would put the copy's key beside its store.

use std::collections::BTreeMap;
use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::Path;

use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use super::BackupError;
use super::keys::{self, Secret};
use crate::adapters::store::SqlCipherStore;

pub const FORMAT: u32 = 1;
pub const MANIFEST: &str = "manifest.json";
pub const STORE: &str = "store.db";
pub const SETTINGS: &str = "settings.json";
pub const RULES: &str = "rules";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Manifest {
    pub format: u32,
    pub app_version: String,
    /// ISO instant, UTC.
    pub created: String,
    pub store_migration: usize,
    /// The key of this copy's `store.db` only, 64 hex digits.
    pub store_key: String,
}

/// A decrypted copy: its manifest and every other file by its path in the zip.
pub struct Unpacked {
    pub manifest: Manifest,
    pub files: BTreeMap<String, Vec<u8>>,
}

/// The encrypted copy of the store, `config`'s settings and rules, for `recipient` (`age1…`). `work` holds the
/// store's export only while it is read.
pub fn create(
    store: &SqlCipherStore,
    config: &Path,
    work: &Path,
    app_version: &str,
    recipient: &str,
) -> Result<Vec<u8>, BackupError> {
    let recipient = keys::recipient(recipient)?;
    fs::create_dir_all(work)?;
    let export = work.join(format!("store-{}.db", uuid::Uuid::new_v4().simple()));
    let key = new_key()?;
    let exported = store.export_to(&export, &key);
    let read = fs::read(&export);
    if let Err(e) = fs::remove_file(&export) {
        log::warn!("backup: the plain export not deleted: {:?}", e.kind());
    }
    let migration = exported?;
    let database = read?;

    let manifest = Manifest {
        format: FORMAT,
        app_version: app_version.to_string(),
        created: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        store_migration: usize::try_from(migration).unwrap_or_default(),
        store_key: key,
    };
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let text = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    // Encrypted pages don't compress.
    let stored = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Stored)
        .large_file(database.len() as u64 >= u32::MAX as u64);
    zip.start_file(MANIFEST, text)?;
    zip.write_all(&serde_json::to_vec_pretty(&manifest).expect("a manifest serializes"))?;
    zip.start_file(STORE, stored)?;
    zip.write_all(&database)?;
    drop(database);
    if let Ok(settings) = fs::read(config.join(SETTINGS)) {
        zip.start_file(SETTINGS, text)?;
        zip.write_all(&settings)?;
    }
    for (name, path) in rules(&config.join(RULES), RULES) {
        zip.start_file(name, text)?;
        zip.write_all(&fs::read(path)?)?;
    }
    let plain = zip.finish()?.into_inner();
    age::encrypt(&recipient, &plain).map_err(|e| BackupError::Failed(e.to_string()))
}

/// Decrypts a copy with the phrase's key. A key that doesn't open it is `WrongPhrase`.
pub fn unpack(encrypted: &[u8], secret: &Secret) -> Result<Unpacked, BackupError> {
    let plain = age::decrypt(&secret.identity(), encrypted).map_err(|e| match e {
        age::DecryptError::NoMatchingKeys => BackupError::WrongPhrase,
        other => BackupError::Failed(other.to_string()),
    })?;
    let mut zip = ZipArchive::new(Cursor::new(plain))?;
    let mut files = BTreeMap::new();
    for index in 0..zip.len() {
        let mut file = zip.by_index(index)?;
        if file.is_dir() {
            continue;
        }
        // A name that climbs out of the folder (`../`) is never written anywhere.
        let Some(name) = file.enclosed_name() else {
            continue;
        };
        let name = name.to_string_lossy().replace('\\', "/");
        let mut bytes = Vec::with_capacity(file.size() as usize);
        file.read_to_end(&mut bytes)?;
        files.insert(name, bytes);
    }
    let manifest = files
        .remove(MANIFEST)
        .ok_or_else(|| BackupError::Failed("copy without a manifest".into()))?;
    let manifest = serde_json::from_slice(&manifest)
        .map_err(|e| BackupError::Failed(format!("manifest: {e}")))?;
    Ok(Unpacked { manifest, files })
}

/// Every file under `dir`, as `(name in the zip, path)`, in a stable order.
fn rules(dir: &Path, prefix: &str) -> Vec<(String, std::path::PathBuf)> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut entries: Vec<_> = entries.flatten().map(|e| e.path()).collect();
    entries.sort();
    entries
        .into_iter()
        .flat_map(|path| {
            let name = format!(
                "{prefix}/{}",
                path.file_name().unwrap_or_default().to_string_lossy()
            );
            if path.is_dir() {
                rules(&path, &name)
            } else {
                vec![(name, path)]
            }
        })
        .collect()
}

fn new_key() -> Result<String, BackupError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| BackupError::Failed(e.to_string()))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}
