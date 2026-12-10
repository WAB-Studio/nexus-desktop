use std::sync::RwLock;

use serde::Serialize;
use serde_json::{Value, json};

use super::module::FieldFormat;
use super::registry::ModuleRegistry;
use crate::ports::{ModuleConnector, PortError};

/// One choice for an id field: picking it sets the id in the payload and the label on the card.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FieldOption {
    pub id: String,
    pub label: String,
    /// An account's currency, when its row has one: the card refuses an amount in another (R4-14).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub currency: Option<String>,
}

/// RF-03: the list an id field offers, read with the read-only tool its schema declares (`"x-card"`), through
/// the module's own connector. Only shown: the picked id is validated again on confirm.
pub async fn field_options(
    registry: &RwLock<ModuleRegistry>,
    connector: &dyn ModuleConnector,
    action: &str,
    field: &str,
) -> Result<Vec<FieldOption>, PortError> {
    let module = connector.module();
    let format = registry
        .read()
        .unwrap()
        .format(module, action, field)
        .map_err(|e| PortError::Failed(e.to_string()))?
        .cloned();
    let (tool, label) = match format {
        Some(FieldFormat::Options { tool, label }) => (tool, label),
        Some(FieldFormat::Folders { tool }) => {
            return Ok(folders(&connector.query(&tool, json!({})).await?));
        }
        _ => {
            return Err(PortError::Failed(format!(
                "{module}.{action}.{field} has no options"
            )));
        }
    };
    let rows = connector.query(&tool, json!({})).await?;
    Ok(list_rows(&rows)
        .iter()
        .filter_map(|row| {
            Some(FieldOption {
                id: row["id"].as_str()?.to_owned(),
                label: row[label.as_str()].as_str()?.to_owned(),
                currency: row["currency"].as_str().map(str::to_owned),
            })
        })
        .collect())
}

/// A read tool's list: as it is, or wrapped in an object (`{ "accounts": [...] }`), since MCP's structured content
/// is always an object. Anything else is no rows.
pub fn list_rows(value: &Value) -> &[Value] {
    let list = match value {
        Value::Object(fields) => fields.values().find(|value| value.is_array()),
        list => Some(list),
    };
    list.and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
}

/// The root (`""`, shown as `/`) and every folder path in a Markdown index, or in a list of paths.
fn folders(index: &Value) -> Vec<FieldOption> {
    let paths: Vec<String> = match index {
        Value::String(markdown) => markdown_folders(markdown),
        Value::Array(paths) => paths
            .iter()
            .filter_map(|path| Some(path.as_str()?.trim_end_matches('/').to_owned()))
            .collect(),
        _ => Vec::new(),
    };
    let root = FieldOption {
        id: String::new(),
        label: "/".into(),
        currency: None,
    };
    let found = paths
        .into_iter()
        .filter(|path| !path.is_empty())
        .map(|path| FieldOption {
            id: path.clone(),
            label: path,
            currency: None,
        });
    std::iter::once(root).chain(found).collect()
}

/// `- Name/` items are folders; an item indented under another folder is inside it.
fn markdown_folders(markdown: &str) -> Vec<String> {
    let mut open: Vec<(usize, String)> = Vec::new();
    let mut paths = Vec::new();
    for line in markdown.lines() {
        let item = line.trim_start();
        let indent = line.len() - item.len();
        let Some(name) = item
            .strip_prefix("- ")
            .or_else(|| item.strip_prefix("* "))
            .and_then(|item| item.trim().strip_suffix('/'))
        else {
            continue;
        };
        while open.last().is_some_and(|(depth, _)| *depth >= indent) {
            open.pop();
        }
        open.push((indent, name.to_owned()));
        let names: Vec<&str> = open.iter().map(|(_, name)| name.as_str()).collect();
        paths.push(names.join("/"));
    }
    paths
}
