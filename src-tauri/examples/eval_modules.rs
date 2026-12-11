//! For the model eval (`eval/run.mjs`, T20): prints what the app hands Claude, so the eval runs on the same
//! prompt, rules and schemas: the enabled modules in the sidecar protocol's shape and each app's read-only tools.

use std::path::Path;

use nexus_lib::modules::{homefund, nodex, registry, timelog, wordbook};
use serde_json::json;

fn main() {
    // The repo root holds `rules/<module>/`, so the shipped rules are read in place and nothing is written.
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    let registry = registry(root);
    let modules: Vec<_> = registry
        .enabled()
        .into_iter()
        .map(|spec| {
            let actions: Vec<_> = spec
                .actions
                .iter()
                .map(|a| json!({ "name": a.name, "schema": a.schema }))
                .collect();
            json!({ "id": spec.id, "rules": spec.rules, "actions": actions })
        })
        .collect();
    let read_tools = json!({
        homefund::ID: homefund::TOOLS.queries,
        nodex::ID: nodex::TOOLS.queries,
        timelog::ID: timelog::TOOLS.queries,
        wordbook::ID: wordbook::TOOLS.queries,
    });
    println!("{}", json!({ "modules": modules, "readTools": read_tools }));
}
