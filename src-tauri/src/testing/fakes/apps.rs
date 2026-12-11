//! The apps' fake MCP servers (RNF-07): each lists the real tools with their real input schemas (`contracts`), checks every call against them and refuses the way
//! the real app does (`fixtures.json`'s `errors`), answers a write's `nexus/commandId` once, and answers the rest with
//! canned rows shaped like the real ones.

use std::sync::Arc;

use jsonschema::error::{TypeKind, ValidationError, ValidationErrorKind};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, ListToolsResult,
    PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool, ToolAnnotations,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::{ErrorData, ServerHandler};
use serde_json::{Map, Value, json};
use uuid::Uuid;

use super::contracts::{CONTRACTS, contract, validator};
use super::{FIXTURES, Fakes, nodex, now_ms};

const COMMAND_ID: &str = "nexus/commandId";
/// The fixture's "Debts" category, which HomeFund's debt guard warns about.
const DEBTS_CATEGORY: &str = "c0000000-0000-4000-8000-000000000004";

#[derive(Clone)]
pub struct FakeApp {
    pub app: &'static str,
    pub fakes: Arc<Fakes>,
}

impl FakeApp {
    fn fixture(&self) -> &'static Value {
        &FIXTURES[self.app]
    }

    fn errors(&self) -> &'static Value {
        &self.fixture()["errors"]
    }

    /// A refusal as the app answers it: `isError` with `{ "error", ... }` as the only text.
    fn refusal(&self, error: &str, extra: Value) -> CallToolResult {
        let mut body = json!({ "error": error });
        if let (Some(body), Value::Object(extra)) = (body.as_object_mut(), extra) {
            body.extend(extra);
        }
        CallToolResult::error(vec![ContentBlock::text(body.to_string())])
    }

    /// shelf's `answerCommandsOnce`: `{ error, code }` with the app's own sentence.
    fn command_refusal(&self, code: &str) -> CallToolResult {
        let sentence = self.errors()["command"][code].as_str().unwrap_or_default();
        self.refusal(sentence, json!({ "code": code }))
    }

    fn not_found(&self) -> CallToolResult {
        if self.app == "nodex" {
            return CallToolResult::error(vec![ContentBlock::text(nodex::not_found().to_string())]);
        }
        self.refusal(
            self.errors()["notFound"].as_str().unwrap_or_default(),
            json!({}),
        )
    }

    fn success(&self, value: Value) -> CallToolResult {
        // TimeLog alone also answers as structured content; the others only as text.
        if self.fixture()["structured"] == true {
            return CallToolResult::structured(value);
        }
        CallToolResult::success(vec![ContentBlock::text(value.to_string())])
    }

    /// The input check every app runs before the tool: HomeFund names each field in Spanish (`input-errors.ts`),
    /// the others answer the MCP SDK's own English sentence.
    fn check_input(&self, tool: &str, arguments: &Value) -> Option<CallToolResult> {
        let validator = validator(self.app, tool);
        // zod strips unknown keys instead of refusing them.
        let issues: Vec<ValidationError> = validator
            .iter_errors(arguments)
            .filter(|e| !matches!(e.kind(), ValidationErrorKind::AdditionalProperties { .. }))
            .collect();
        if issues.is_empty() {
            return None;
        }
        if self.errors()["style"] == "fields" {
            let input = &self.errors()["input"];
            let fields: Vec<(String, String)> =
                issues.iter().map(|e| field_issue(e, input)).collect();
            let mut sentences: Vec<String> = Vec::new();
            for (field, reason) in &fields {
                let sentence = if field.is_empty() {
                    reason.clone()
                } else {
                    format!("{field} {reason}")
                };
                if !sentences.contains(&sentence) {
                    sentences.push(sentence);
                }
            }
            let field = &fields[0].0;
            let extra = if field.is_empty() {
                json!({})
            } else {
                json!({ "field": field })
            };
            return Some(self.refusal(&sentences.join("; "), extra));
        }
        let issues: Vec<String> = issues.iter().map(sdk_issue).collect();
        let text = format!(
            "Input validation error: Invalid arguments for tool {tool}: {}",
            issues.join(", ")
        );
        Some(CallToolResult::error(vec![ContentBlock::text(text)]))
    }

    fn answer(&self, tool: &str, arguments: &Value) -> CallToolResult {
        let fixture = self.fixture();
        let canned = fixture["answers"][tool].clone();
        if self.app == "nodex" {
            match nodex::answer(&self.fakes, tool, arguments, &canned) {
                Some(Ok(answer)) => return self.success(answer),
                Some(Err(refusal)) => {
                    return CallToolResult::error(vec![ContentBlock::text(refusal.to_string())]);
                }
                None => {}
            }
        }
        // A read by id or title answers only for the row the fixture has; anything else is not found.
        if let Some(argument) = fixture["lookups"][tool].as_str() {
            let wanted = &arguments[argument];
            let known = ["id", "title"]
                .iter()
                .any(|key| canned.get(*key) == Some(wanted));
            if !known {
                return self.not_found();
            }
        }
        let created = || {
            let calls = self.fakes.received().remove(self.app).unwrap_or_default();
            let persons = calls
                .into_iter()
                .filter(|call| call["tool"] == "create_person");
            persons
                .map(|call| call["arguments"].clone())
                .collect::<Vec<_>>()
        };
        match tool {
            // Like HomeFund: no check of repeated names, so every new command adds one.
            "create_person" => {
                self.success(json!({ "labelId": format!("per-new-{}", created().len()) }))
            }
            "list_persons" => {
                let added = created().into_iter().enumerate().map(|(n, person)| {
                    json!({ "id": format!("per-new-{}", n + 1), "name": person["name"], "alreadyOwed": person["alreadyOwed"] })
                });
                let canned = canned.as_array().into_iter().flatten().cloned();
                self.success(Value::Array(canned.chain(added).collect()))
            }
            // Like HomeFund's debt guard (RF-11): written, with a warning.
            "record_movement" if arguments["categoryId"] == DEBTS_CATEGORY => {
                let mut canned = canned;
                canned["warnings"] = json!([{ "code": "debtLikeCategory", "message": "This category reads like a debt payment" }]);
                self.success(canned)
            }
            "list_inbox" => self.success(Value::Array(self.pending())),
            "accept_deliveries" | "reject_deliveries" => self.decide(tool, arguments),
            // A day answers for the day asked, not the fixture's.
            "get_day" => {
                let mut canned = canned;
                if let Some(day) = arguments.get("day") {
                    canned["day"] = day.clone();
                }
                self.success(canned)
            }
            _ => self.success(canned),
        }
    }

    /// The Inbox's pending deliveries: the fixture's, while the scenario fills it, less the ones decided.
    fn pending(&self) -> Vec<Value> {
        let state = self.fakes.0.lock().unwrap();
        if !state.inbox {
            return Vec::new();
        }
        let items = self.fixture()["inbox"].as_array().into_iter().flatten();
        items
            .filter(|item| !state.decided.iter().any(|id| item["id"] == id.as_str()))
            .cloned()
            .collect()
    }

    /// Like HomeFund: the whole batch is refused when one id isn't a pending delivery, naming it.
    fn decide(&self, tool: &str, arguments: &Value) -> CallToolResult {
        let ids: Vec<String> = if tool == "accept_deliveries" {
            let items = arguments["deliveries"].as_array().into_iter().flatten();
            items
                .filter_map(|d| d["id"].as_str().map(str::to_string))
                .collect()
        } else {
            let items = arguments["ids"].as_array().into_iter().flatten();
            items
                .filter_map(|id| id.as_str().map(str::to_string))
                .collect()
        };
        let pending = self.pending();
        if let Some(missing) = ids
            .iter()
            .find(|id| !pending.iter().any(|item| item["id"] == id.as_str()))
        {
            let error = self.errors()["notFound"].as_str().unwrap_or_default();
            return self.refusal(error, json!({ "deliveryId": missing }));
        }
        self.fakes
            .0
            .lock()
            .unwrap()
            .decided
            .extend(ids.iter().cloned());
        let answer = if tool == "accept_deliveries" {
            let accepted: Vec<Value> = ids
                .iter()
                .map(|id| json!({ "deliveryId": id, "transactionId": Uuid::new_v4() }))
                .collect();
            json!({ "count": accepted.len(), "accepted": accepted })
        } else {
            let silenced = arguments["silenceShape"] == true;
            json!({ "count": ids.len(), "rejected": ids, "silenced": silenced })
        };
        self.success(answer)
    }

    /// shelf's `answerCommandsOnce` for a write: a bad id is refused, an id already answered gets the same answer
    /// (or `otherTool` when it was another tool's), and only an answer that isn't a refusal is kept.
    fn once(
        &self,
        tool: &str,
        command_id: Option<&Value>,
        call: impl FnOnce() -> CallToolResult,
    ) -> CallToolResult {
        let Some(command_id) = command_id else {
            return call();
        };
        let Some(id) = command_id.as_str().filter(|id| Uuid::parse_str(id).is_ok()) else {
            return self.command_refusal("badCommandId");
        };
        let key = (self.app.to_string(), id.to_lowercase());
        let stored = self.fakes.0.lock().unwrap().commands.get(&key).cloned();
        if let Some((stored_tool, result)) = stored {
            return if stored_tool == tool {
                result
            } else {
                self.command_refusal("otherTool")
            };
        }
        let result = call();
        if result.is_error != Some(true) {
            let mut state = self.fakes.0.lock().unwrap();
            state
                .commands
                .insert(key, (tool.to_string(), result.clone()));
        }
        result
    }
}

/// HomeFund's `describeIssues`: the field's path and why, in the catalogue's words.
fn field_issue(error: &ValidationError, input: &Value) -> (String, String) {
    let mut path: Vec<String> = error
        .instance_path()
        .to_string()
        .split('/')
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    let say = |key: &str| {
        input
            .pointer(key)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string()
    };
    let reason = match error.kind() {
        ValidationErrorKind::Required { property } => {
            path.push(property.as_str().unwrap_or_default().to_string());
            say("/required")
        }
        ValidationErrorKind::Type { kind } => {
            let expected = match kind {
                TypeKind::Single(t) => t.to_string(),
                TypeKind::Multiple(_) => "other".into(),
            };
            let key = match expected.as_str() {
                "integer" => "int",
                "string" | "number" | "boolean" | "array" | "object" => expected.as_str(),
                _ => "other",
            };
            say(&format!("/type/{key}"))
        }
        ValidationErrorKind::Format { format } => {
            let key = if ["uuid", "date"].contains(&format.as_str()) {
                format.as_str()
            } else {
                "other"
            };
            say(&format!("/format/{key}"))
        }
        ValidationErrorKind::Enum { options } => {
            let values: Vec<String> = options
                .as_array()
                .into_iter()
                .flatten()
                .map(|v| v.as_str().map_or_else(|| v.to_string(), str::to_string))
                .collect();
            say("/oneOf").replace("{values}", &values.join(", "))
        }
        ValidationErrorKind::MinLength { limit } => {
            say("/tooSmall/string").replace("{min}", &limit.to_string())
        }
        ValidationErrorKind::MinItems { limit } => {
            say("/tooSmall/array").replace("{min}", &limit.to_string())
        }
        ValidationErrorKind::Minimum { limit } => {
            say("/tooSmall/number").replace("{min}", &limit.to_string())
        }
        ValidationErrorKind::MaxLength { limit } => {
            say("/tooBig/string").replace("{max}", &limit.to_string())
        }
        ValidationErrorKind::MaxItems { limit } => {
            say("/tooBig/array").replace("{max}", &limit.to_string())
        }
        ValidationErrorKind::Maximum { limit } => {
            say("/tooBig/number").replace("{max}", &limit.to_string())
        }
        _ => say("/invalid"),
    };
    (path.join("."), reason)
}

/// The MCP SDK's `formatIssue`: `path: message`, the path dotted.
fn sdk_issue(error: &ValidationError) -> String {
    let mut path: Vec<String> = error
        .instance_path()
        .to_string()
        .split('/')
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    let message = match error.kind() {
        ValidationErrorKind::Required { property } => {
            path.push(property.as_str().unwrap_or_default().to_string());
            "Invalid input: expected a value, received undefined".to_string()
        }
        _ => format!("Invalid input: {error}"),
    };
    if path.is_empty() {
        message
    } else {
        format!("{}: {message}", path.join("."))
    }
}

impl ServerHandler for FakeApp {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        let contracts = CONTRACTS[self.app].as_object().into_iter().flatten();
        let tools = contracts
            .map(|(name, contract)| {
                let schema: Map<String, Value> = contract["inputSchema"]
                    .as_object()
                    .cloned()
                    .unwrap_or_default();
                let read_only = contract["readOnly"] == true;
                Tool::new(name.clone(), format!("Fake {} {name}", self.app), schema)
                    .with_annotations(ToolAnnotations::new().read_only(read_only))
            })
            .collect();
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let command_id = context.meta.get(COMMAND_ID);
        self.fakes.record(
            self.app,
            json!({
                "tool": request.name,
                "arguments": request.arguments.clone(),
                "commandId": command_id,
                "atMs": now_ms(),
            }),
        );
        let tool = request.name.to_string();
        // The MCP SDK: a tool the server doesn't have is a protocol error, not a tool result.
        let Some(contract) = contract(self.app, &tool) else {
            return Err(ErrorData::invalid_params(
                format!("Tool {tool} not found"),
                None,
            ));
        };
        let arguments = Value::Object(request.arguments.unwrap_or_default());
        // The SDK checks the input before the tool, and the command id with it, runs.
        if let Some(refusal) = self.check_input(&tool, &arguments) {
            return Ok(refusal.into());
        }
        let call = || self.answer(&tool, &arguments);
        // Read tools ignore the command id.
        let result = if contract["readOnly"] == true {
            call()
        } else {
            self.once(&tool, command_id, call)
        };
        Ok(result.into())
    }
}
