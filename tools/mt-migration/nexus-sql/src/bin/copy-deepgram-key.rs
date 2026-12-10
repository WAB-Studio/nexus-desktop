//! Copies Meeting Transcriber's Deepgram key (`MeetingTranscriber:deepgram` in Windows Credential Manager) into
//! Nexus's entry (`deepgram.key`, read by `adapters/deepgram`). The key is never printed.

use std::collections::HashMap;
use std::process;

fn main() {
    if let Err(e) = run() {
        eprintln!("copy-deepgram-key: {e}");
        process::exit(1);
    }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    // Sets Windows' store as the default one, which keyring-core's entry below needs.
    keyring::Entry::store_status()
        .as_ref()
        .map_err(|e| e.to_string())?;
    let target = HashMap::from([("target", "MeetingTranscriber:deepgram")]);
    let key = keyring_core::Entry::new_with_modifiers("MeetingTranscriber", "api-key", &target)?
        .get_password()?;
    let key = key.trim();
    if key.is_empty() {
        return Err("Meeting Transcriber's key is empty".into());
    }
    keyring::Entry::new("com.wabstudio.nexus", "deepgram.key")?.set_password(key)?;
    println!("copied ({} characters)", key.len());
    Ok(())
}
