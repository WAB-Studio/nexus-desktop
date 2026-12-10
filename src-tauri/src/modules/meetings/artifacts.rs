//! A recording's files as the meetings store lists them (`artifacts`): the audio, Deepgram's results
//! and the manifest stay on disk, in `meetings/<id>/`, as Meeting Transcriber keeps them.

use std::fs;
use std::io;
use std::path::Path;

use sha2::{Digest, Sha256};

use super::ID;
use super::model::Artifact;

/// MT's whole recording (both channels), when a meeting was moved over from it.
pub const MT_AUDIO: &str = "audio.wav";

/// The folder's files Nexus knows, by name.
pub fn of(dir: &Path) -> io::Result<Vec<Artifact>> {
    let folder = dir
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    let mut found = Vec::new();
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        let name = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();
        let Some(kind) = kind(&name) else { continue };
        let bytes = fs::read(&path)?;
        found.push(Artifact {
            kind: kind.into(),
            relative_path: format!("{ID}/{folder}/{name}"),
            byte_size: bytes.len() as u64,
            sha256: hex(&bytes),
        });
    }
    found.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    Ok(found)
}

fn kind(name: &str) -> Option<&'static str> {
    let chunk = (name.starts_with("app-") || name.starts_with("mic-")) && name.ends_with(".wav");
    match name {
        _ if chunk || name == MT_AUDIO => Some("audio"),
        "app.json" | "mic.json" => Some("deepgram_response"),
        "manifest.json" => Some("manifest"),
        _ => None,
    }
}

/// What was sent to Deepgram, as one hash: of the audio files' hashes, in order.
pub fn audio_sha256(artifacts: &[Artifact]) -> String {
    let joined: String = artifacts
        .iter()
        .filter(|a| a.kind == "audio")
        .map(|a| a.sha256.as_str())
        .collect();
    hex(joined.as_bytes())
}

/// SHA-256 in hex.
pub fn hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
