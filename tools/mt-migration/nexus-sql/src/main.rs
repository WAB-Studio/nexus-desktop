//! Runs a SQL file against Nexus's encrypted database, opened as Nexus opens it (`adapters/store.rs`): the raw key
//! `store-key` from Windows Credential Manager. For moving meetings over from Meeting Transcriber by hand.
//!
//! nexus-sql <nexus.db> <file.sql>

use std::{env, fs, process};

/// Nexus's bundle identifier: the credential store's service and the app data folder's name.
const SERVICE: &str = "com.wabstudio.nexus";

fn main() {
    let args: Vec<String> = env::args().collect();
    let [_, db, sql] = args.as_slice() else {
        eprintln!("usage: nexus-sql <nexus.db> <file.sql>");
        process::exit(2);
    };
    if let Err(e) = run(db, sql) {
        eprintln!("nexus-sql: {e}");
        process::exit(1);
    }
}

fn run(db: &str, sql: &str) -> Result<(), Box<dyn std::error::Error>> {
    let sql = fs::read_to_string(sql)?;
    let key = keyring::Entry::new(SERVICE, "store-key")?.get_password()?;
    let conn = rusqlite::Connection::open(db)?;
    conn.execute_batch(&format!("PRAGMA key = \"x'{key}'\";"))?;
    // A wrong key fails here, before anything is written.
    conn.query_row("SELECT count(*) FROM sqlite_master", [], |_| Ok(()))?;
    conn.execute_batch(&sql)?;
    println!("done: {} change(s)", conn.total_changes());
    Ok(())
}
