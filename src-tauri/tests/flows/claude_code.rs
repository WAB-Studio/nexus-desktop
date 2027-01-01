//! RF-40: the models are Claude Code's own aliases, and Nexus keeps it up to date without getting in the way.

use std::time::Duration;

use nexus_lib::adapters::claude::code::{Code, family, models};
use nexus_lib::claude_code::due;
use serde_json::json;

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

#[test]
fn an_explicit_id_an_older_nexus_saved_counts_as_its_family() {
    for (saved, expected) in [
        ("claude-opus-5-5", Some("opus")),
        ("claude-fable-5-2", Some("fable")),
        ("claude-3-5-haiku-20241022", Some("haiku")),
        ("sonnet", Some("sonnet")),
        ("gpt-5", None),
    ] {
        assert_eq!(family(saved), expected, "{saved}");
    }
}

#[test]
fn each_family_has_the_version_its_alias_means_and_none_without_claude_code() {
    let code: Code = serde_json::from_value(json!({
        "version": "2.1.358",
        "models": [
            { "value": "default", "id": "claude-opus-5-6" },
            { "value": "claude-opus-5-5", "id": "claude-opus-5-5" },
            { "value": "opus", "id": "claude-opus-5-6" },
            { "value": "sonnet", "id": "claude-sonnet-5" },
            { "value": "haiku", "id": "claude-haiku-4-5-20251001" },
        ]
    }))
    .unwrap();
    let said = |offered| -> Vec<_> {
        let models = models(offered).into_iter();
        models.map(|m| (m.family, m.version)).collect()
    };
    let version = |v: &str| Some(v.to_string());
    assert_eq!(
        said(&code.models),
        [
            ("haiku", version("4.5")),
            ("sonnet", version("5")),
            ("opus", version("5.6")),
            ("fable", None),
        ]
    );
    let alone = ["haiku", "sonnet", "opus", "fable"].map(|family| (family, None));
    assert_eq!(said(&[]), alone);
}

#[test]
fn claude_code_updates_at_the_start_and_daily_but_never_switched_off_or_while_busy() {
    assert!(due(true, false, None));
    assert!(due(true, false, Some((DAY, true))));
    assert!(!due(true, false, Some((DAY / 2, true))));
    assert!(due(true, false, Some((DAY / 2, false))), "after a failure");
    assert!(!due(true, false, Some((DAY / 100, false))));
    for last in [None, Some((DAY, true))] {
        assert!(!due(false, false, last), "switched off");
        assert!(
            !due(true, true, last),
            "a meeting records or studyAid works"
        );
    }
}
