use std::sync::RwLock;

use serde::Serialize;
use serde_json::json;

use super::module::FieldFormat;
use super::registry::ModuleRegistry;
use crate::ports::{ModuleConnector, PortError};

/// One choice for an id field: picking it sets the id in the payload and the label on the card.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FieldOption {
    pub id: String,
    pub label: String,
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
    let Some(FieldFormat::Options { tool, label }) = format else {
        return Err(PortError::Failed(format!(
            "{module}.{action}.{field} has no options"
        )));
    };
    let rows = connector.query(&tool, json!({})).await?;
    Ok(rows
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|row| {
            Some(FieldOption {
                id: row["id"].as_str()?.to_owned(),
                label: row[label.as_str()].as_str()?.to_owned(),
            })
        })
        .collect())
}
