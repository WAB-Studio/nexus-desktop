//! The real apps' MCP contracts (RNF-07): `contracts.json` is each tool's input schema and whether it only reads, as
//! shelf's `tools/list` serves them, for every tool the fakes answer. `scripts/mcp-contracts/refresh.mjs` writes it
//! from shelf, and CI's `mcp-contracts` job fails when shelf no longer matches it.

use std::collections::BTreeMap;
use std::sync::LazyLock;

use jsonschema::Validator;
use serde_json::Value;

pub static CONTRACTS: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../contracts.json")).expect("invalid testing/contracts.json")
});

/// One validator per app and tool, built once.
static VALIDATORS: LazyLock<BTreeMap<(String, String), Validator>> = LazyLock::new(|| {
    let apps = CONTRACTS.as_object().expect("contracts are an object");
    let tools = apps.iter().flat_map(|(app, tools)| {
        let tools = tools.as_object().expect("an app's contracts are an object");
        tools
            .iter()
            .map(move |(tool, contract)| (app, tool, contract))
    });
    tools
        .map(|(app, tool, contract)| {
            let validator = jsonschema::options()
                .should_validate_formats(true)
                .build(&contract["inputSchema"])
                .unwrap_or_else(|e| panic!("invalid schema for {app}.{tool}: {e}"));
            ((app.clone(), tool.clone()), validator)
        })
        .collect()
});

pub fn contract(app: &str, tool: &str) -> Option<&'static Value> {
    CONTRACTS.get(app)?.get(tool)
}

pub fn validator(app: &str, tool: &str) -> &'static Validator {
    &VALIDATORS[&(app.to_string(), tool.to_string())]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::adapters::mcp::McpTools;
    use crate::modules::{homefund, nodex, timelog, wordbook};
    use crate::testing::fakes::FIXTURES;

    fn modules() -> [(&'static str, McpTools, Vec<crate::core::module::ActionSpec>); 4] {
        [
            (
                homefund::ID,
                homefund::TOOLS,
                homefund::spec(String::new()).actions,
            ),
            (nodex::ID, nodex::TOOLS, nodex::spec(String::new()).actions),
            (
                wordbook::ID,
                wordbook::TOOLS,
                wordbook::spec(String::new()).actions,
            ),
            (
                timelog::ID,
                timelog::TOOLS,
                timelog::spec(String::new()).actions,
            ),
        ]
    }

    fn properties(schema: &Value) -> Vec<&String> {
        schema["properties"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(name, _)| name)
            .collect()
    }

    /// Every tool Nexus calls is one the real app has, reads only where Nexus treats it as a query, and the fakes
    /// answer it; every tool the fakes answer is in the contracts.
    #[test]
    fn nexus_calls_only_real_tools() {
        for (app, tools, _) in modules() {
            let writes = tools.actions.iter().map(|(_, tool)| (*tool, false));
            for (tool, read_only) in writes.chain(tools.queries.iter().map(|tool| (*tool, true))) {
                let contract = contract(app, tool)
                    .unwrap_or_else(|| panic!("{app}.{tool} is not in contracts.json"));
                assert_eq!(contract["readOnly"], read_only, "{app}.{tool}: readOnly");
                assert!(
                    FIXTURES[app]["answers"].get(tool).is_some(),
                    "the fake {app} doesn't answer {tool}"
                );
            }
            for tool in FIXTURES[app]["answers"].as_object().unwrap().keys() {
                validator(app, tool);
            }
        }
    }

    /// A payload is sent as the tool's arguments (decisions: «the action's schema mirrors the tool's input»): each
    /// field an action has is one the tool takes, and each field the tool requires the action requires too, or its
    /// connector adds.
    #[test]
    fn actions_mirror_the_real_inputs() {
        // HomeFund's connector adds these (`modules/homefund/connector.rs`).
        let added = ["requestRef", "fromAccountId", "toAccountId"];
        for (app, tools, actions) in modules() {
            for action in actions {
                let tool = tools
                    .actions
                    .iter()
                    .find(|(name, _)| *name == action.name)
                    .unwrap()
                    .1;
                let mut input = &contract(app, tool).unwrap()["inputSchema"];
                match (app, action.name) {
                    // One delivery per command, sent as the batch's only item.
                    ("homefund", "accept_delivery") => {
                        input = &input["properties"]["deliveries"]["items"]
                    }
                    // Sent as `{ ids: [id] }`; Nodex's secret is saved as `{ note, label, value }` (their connectors).
                    // `already_owed` is flat on the card and nested as `alreadyOwed` by the connector. A batch of notes
                    // goes as one `note` per item, whose fields `note` already mirrors.
                    ("homefund", "reject_delivery" | "already_owed")
                    | ("nodex", "save_secret" | "notes") => {
                        continue;
                    }
                    _ => {}
                }
                let taken = properties(input);
                let given = properties(&action.schema);
                // The core copies a note's `body_lines` into `body` before the card (`core::pasted`): never sent.
                for field in given.iter().filter(|field| field.as_str() != "body_lines") {
                    assert!(
                        taken.contains(field),
                        "{app}.{}: {tool} has no {field}",
                        action.name
                    );
                }
                let demanded = action.schema["required"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default();
                for required in input["required"].as_array().into_iter().flatten() {
                    let name = required.as_str().unwrap();
                    let covered =
                        demanded.contains(required) || (app == "homefund" && added.contains(&name));
                    assert!(covered, "{app}.{}: {tool} requires {name}", action.name);
                }
            }
        }
    }
}
