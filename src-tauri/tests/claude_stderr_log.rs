//! A Claude failure is logged with a classified reason, never with the raw stderr that can echo the phrase (RNF-11).

use nexus_lib::adapters::claude::stderr::{Stderr, failure_line};

#[test]
fn the_failure_line_keeps_the_reason_and_drops_the_phrase() {
    let stderr = Stderr::default();
    stderr.note("Parsing phrase: groceries at the corner shop for my sister");
    stderr.note("Error: Invalid API key · Please run /login");
    stderr.note("    at the corner shop for my sister");

    let line = failure_line(true, "Claude took too long", "exit code: 1", &stderr);

    assert!(!line.contains("groceries"), "{line}");
    assert!(!line.contains("corner shop"), "{line}");
    assert!(!line.contains("sister"), "{line}");
    assert!(line.contains("not logged in"), "{line}");
    assert!(line.contains("exit code: 1"), "{line}");
}

#[test]
fn stderr_without_a_known_marker_is_unclassified() {
    let stderr = Stderr::default();
    assert_eq!(stderr.summary(), "none");
    stderr.note("dinner with Ana at the usual place");
    assert_eq!(stderr.summary(), "1 lines, unclassified");
}
