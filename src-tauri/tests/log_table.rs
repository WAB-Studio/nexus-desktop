//! RF-67: the log table keeps lines newest first, filters them by level and area, and deletes the old ones.

mod common;

use nexus_lib::adapters::log_store::LogEntry;
use nexus_lib::log_table::area;

fn entry(at: i64, level: &str, area: &str) -> LogEntry {
    LogEntry {
        at,
        level: level.into(),
        area: area.into(),
        message: format!("line {at}"),
    }
}

#[test]
fn records_filters_and_prunes() {
    let store = common::temp_store();
    for line in [
        entry(1, "info", "backup"),
        entry(2, "warn", "google"),
        entry(3, "error", "backup"),
    ] {
        store.add_log(&line).unwrap();
    }

    let all = store.log_entries(None, None, 500).unwrap();
    assert_eq!(all.iter().map(|e| e.at).collect::<Vec<_>>(), [3, 2, 1]);
    assert_eq!(
        store.log_entries(Some("warn"), None, 500).unwrap(),
        [entry(2, "warn", "google")]
    );
    assert_eq!(
        store.log_entries(None, Some("backup"), 1).unwrap(),
        [entry(3, "error", "backup")]
    );
    assert_eq!(store.log_areas().unwrap(), ["backup", "google"]);

    assert_eq!(store.prune_log(3).unwrap(), 2);
    assert_eq!(
        store.log_entries(None, None, 500).unwrap(),
        [entry(3, "error", "backup")]
    );
    store.clear_log().unwrap();
    assert!(store.log_entries(None, None, 500).unwrap().is_empty());
}

#[test]
fn areas_come_from_the_module() {
    assert_eq!(area("nexus_lib::modules::backup::runtime"), "backup");
    assert_eq!(area("nexus_lib::adapters::google"), "google");
    assert_eq!(area("nexus_lib::bar"), "bar");
    assert_eq!(area("nexus_lib::ui"), "ui");
    assert_eq!(area("nexus_lib"), "app");
}
