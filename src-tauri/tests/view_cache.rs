//! RF-07, RF-12: a reopened window starts from what its views last showed, kept in the encrypted store.

mod common;

use nexus_lib::adapters::view_cache::MAX_BYTES;
use serde_json::json;

#[test]
fn kept_views_come_back_until_forgotten() {
    let store = common::temp_store();
    store.keep_view("inbox", &json!([{ "id": "a" }])).unwrap();
    store.keep_view("inbox", &json!([{ "id": "b" }])).unwrap();
    store.keep_view("sync", &json!([])).unwrap();
    let views = store.kept_views().unwrap();
    assert_eq!(views["inbox"], json!([{ "id": "b" }]));
    assert_eq!(views["sync"], json!([]));

    // Too large to keep: the older answer goes too, never shown out of date.
    store
        .keep_view("inbox", &json!("x".repeat(MAX_BYTES)))
        .unwrap();
    assert!(!store.kept_views().unwrap().contains_key("inbox"));

    store.forget_views().unwrap();
    assert!(store.kept_views().unwrap().is_empty());
}
