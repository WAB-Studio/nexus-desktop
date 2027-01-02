//! The test MCP's tools, as `SPEC.md` lists them. Input only ever reaches Nexus's own windows.

use std::fs;
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, ListToolsResult,
    PaginatedRequestParams, ServerCapabilities, ServerConfig,
};
use rmcp::service::{RequestContext, RoleServer};
use rmcp::{ErrorData, ServerHandler};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_global_shortcut::GlobalShortcutExt;
use tauri_plugin_updater::UpdaterExt;

use super::catalog::{MAX_WAIT, tools};
use super::hearing::Speech;
use super::keys::{self, Keys, type_in_nexus};
use super::{Scenario, Target, TestMcp, reset, studyaid};
use crate::adapters::deepgram::Deepgram;
use crate::adapters::session::Session;
use crate::adapters::windows::desktop;
use crate::bar;
use crate::commands::modules::Registry;
use crate::main_window;
use crate::modules::meetings::overview;
use crate::modules::meetings::runtime::MeetingsState;
use crate::ports::{PortError, Store};

const HISTORY_ROWS: usize = 50;
const LOG_LINES: usize = 200;
/// A tool call that takes longer answers with an error instead of hanging the session.
const CALL_LIMIT: Duration = Duration::from_secs(20);

#[derive(Clone)]
pub struct Tester<R: Runtime>(AppHandle<R>);

impl<R: Runtime> Tester<R> {
    pub fn new(app: AppHandle<R>) -> Self {
        Self(app)
    }

    async fn call(&self, tool: &str, args: &Value) -> Result<Vec<ContentBlock>, PortError> {
        let app = &self.0;
        let test = app.state::<TestMcp>();
        let ok = |text: &str| Ok(vec![ContentBlock::text(text)]);
        match tool {
            "screenshot" => {
                let window = self.window(args["window"].as_str())?;
                let png = blocking(move || desktop::screenshot(window)).await?;
                Ok(vec![ContentBlock::image(STANDARD.encode(png), "image/png")])
            }
            "ui_tree" => {
                let windows = match args["window"].as_str() {
                    Some(label) => vec![self.window(Some(label))?],
                    None => self.visible().into_iter().map(|(_, hwnd)| hwnd).collect(),
                };
                if windows.is_empty() {
                    return Err(failed("no Nexus window is open"));
                }
                let (nodes, cut) = blocking(move || desktop::tree(&windows)).await?;
                *test.targets.lock().unwrap() = targets(&nodes);
                let mut text = render(&nodes);
                if cut {
                    text += "\n… cut: the tree was too deep, too large or too slow to read";
                }
                ok(&text)
            }
            "click" => {
                let middle = json!({ "x": 0.5, "y": 0.5 });
                let (x, y) = self.point(args, &middle)?;
                blocking(move || desktop::click(x, y)).await?;
                ok("clicked")
            }
            "click_at" => {
                let (x, y) = self.point(args, args)?;
                blocking(move || desktop::click(x, y)).await?;
                ok("clicked")
            }
            "drag" => {
                let from = self.point(args, &args["from"])?;
                let to = self.point(args, &args["to"])?;
                blocking(move || desktop::drag(from, to)).await?;
                ok("dragged")
            }
            "scroll" => {
                let at = self.point(args, &json!({ "x": 0.5, "y": 0.5 }))?;
                let [[.., height], _] = self.element(args)?;
                let pixels = args["pages"].as_f64().unwrap_or(1.0) * f64::from(height);
                let pixels = pixels / self.scale();
                blocking(move || desktop::scroll(at, pixels)).await?;
                ok("scrolled")
            }
            "type" => {
                self.nexus_in_front()?;
                type_in_nexus(args["text"].as_str().unwrap_or_default().to_string()).await?;
                ok("typed")
            }
            "press" => {
                self.nexus_in_front()?;
                match keys::key(args["key"].as_str().unwrap_or_default())? {
                    Keys::Text(text) => type_in_nexus(text).await?,
                    Keys::Named(expression) => {
                        blocking(move || desktop::send_keys(&expression)).await?
                    }
                }
                ok("pressed")
            }
            "hotkey" => {
                let keys = args["keys"].as_str().unwrap_or_default();
                if !app.global_shortcut().is_registered(keys) {
                    self.nexus_in_front()?;
                }
                let expression = keys::hotkey(keys)?;
                blocking(move || desktop::send_keys(&expression)).await?;
                ok("pressed")
            }
            "read_state" => ok(&serde_json::to_string_pretty(&self.state().await?).unwrap()),
            "wait_bar" => {
                let state = match self.bar_open() {
                    true => test.bar.settled(waited(args)).await,
                    false => closed(),
                };
                ok(&serde_json::to_string_pretty(&state).unwrap())
            }
            "wait_studyaid" => {
                let state = studyaid::settled(app, waited(args)).await;
                ok(&serde_json::to_string_pretty(&state).unwrap())
            }
            "studyaid_say" => {
                test.started_at_ms().ok_or_else(super::off)?;
                let unsure = args["unsure"].as_array().into_iter().flatten();
                let unsure = unsure.filter_map(Value::as_str).map(Into::into);
                test.speaker.say(Speech {
                    text: args["text"].as_str().unwrap_or_default().into(),
                    unsure: unsure.collect(),
                });
                ok("said from now on")
            }
            "open_main_window" => {
                app.emit(main_window::OPEN_REQUESTED, args["view"].as_str())
                    .map_err(failed)?;
                ok("opened")
            }
            "read_logs" => ok(&self.logs()?),
            "set_scenario" => {
                let scenario: Scenario =
                    serde_json::from_value(args["name"].clone()).map_err(failed)?;
                test.set_scenario(app, scenario)?;
                ok("scenario set")
            }
            "reset" => {
                let since = test.started_at_ms().ok_or_else(super::off)?;
                reset(app, since)?;
                test.set_scenario(app, Scenario::Fake)?;
                ok("reset")
            }
            "real_meters" => {
                test.started_at_ms().ok_or_else(super::off)?;
                let on = args["on"].as_bool().unwrap_or(false);
                app.state::<MeetingsState>()
                    .lock()
                    .unwrap()
                    .set_real_meters(on);
                ok(if on {
                    "meters hear the real devices"
                } else {
                    "meters hear the fake tones"
                })
            }
            "meeting_live_line" => {
                test.started_at_ms().ok_or_else(super::off)?;
                ok(&super::copilot::live_line(app, args)?)
            }
            "nodex_note" => {
                let (fakes, _) = test.fakes().ok_or_else(super::off)?;
                let note = args["note"].as_str().unwrap_or_default();
                let to = args["state"].as_str().unwrap_or_default();
                ok(&fakes.nodex_note(note, to).map_err(failed)?)
            }
            "app_version" => ok(&app.package_info().version.to_string()),
            "install_update" => {
                if cfg!(debug_assertions) {
                    return ok("a dev build doesn't update");
                }
                let update = app
                    .updater()
                    .map_err(failed)?
                    .check()
                    .await
                    .map_err(failed)?;
                let Some(update) = update else {
                    return ok("no newer version");
                };
                let found = format!("installing {}; Nexus restarts", update.version);
                // After this answer is sent: the installer closes Nexus.
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    log::info!("installing an update from the test MCP");
                    match update.download_and_install(|_, _| {}, || {}).await {
                        Ok(()) => app.restart(),
                        Err(e) => log::warn!("update not installed: {e}"),
                    }
                });
                ok(&found)
            }
            _ => Err(failed(format!("no tool {tool}"))),
        }
    }

    /// Nexus's visible windows, as (label, handle). `windows`, not `webview_windows`: with a website open the
    /// main window holds several webviews and isn't listed there.
    fn visible(&self) -> Vec<(String, isize)> {
        let windows = self.0.windows();
        windows
            .into_iter()
            .filter(|(_, w)| w.is_visible().unwrap_or(false))
            .filter_map(|(label, w)| Some((label, w.hwnd().ok()?.0 as isize)))
            .collect()
    }

    fn window(&self, label: Option<&str>) -> Result<isize, PortError> {
        let visible = self.visible();
        let front = desktop::foreground_window();
        let found = match label {
            Some(label) => visible.iter().find(|(l, _)| l == label),
            None => visible
                .iter()
                .find(|(_, hwnd)| *hwnd == front)
                .or(visible.first()),
        };
        found
            .map(|(_, hwnd)| *hwnd)
            .ok_or_else(|| failed("that Nexus window is not open"))
    }

    fn bar_open(&self) -> bool {
        self.0
            .get_webview_window(bar::LABEL)
            .is_some_and(|w| w.is_visible().unwrap_or(false))
    }

    /// Where the element `ref` of the last `ui_tree` is, and its window.
    fn element(&self, args: &Value) -> Result<Target, PortError> {
        let test = self.0.state::<TestMcp>();
        let targets = test.targets.lock().unwrap();
        let target = args["ref"]
            .as_u64()
            .and_then(|r| targets.get(r as usize).copied());
        target.ok_or_else(|| failed("unknown ref: call ui_tree first"))
    }

    /// A point of that element, `{ x, y }` from 0 to 1, on the screen: only with Nexus in front and inside the
    /// element's window, as what is there gets the input.
    fn point(&self, args: &Value, inside: &Value) -> Result<(i32, i32), PortError> {
        self.nexus_in_front()?;
        let [[left, top, width, height], window] = self.element(args)?;
        if width <= 0 || height <= 0 {
            return Err(failed(
                "that element has no size: use click_at on the one that holds it",
            ));
        }
        let along = |from: i32, length: i32, part: &Value| -> Result<i32, PortError> {
            let part = part.as_f64().filter(|part| (0.0..=1.0).contains(part));
            let part = part.ok_or_else(|| failed("x and y go from 0 to 1"))?;
            // Its last pixel, not the first one past it.
            Ok(from + (f64::from(length - 1) * part).round() as i32)
        };
        let x = along(left, width, &inside["x"])?;
        let y = along(top, height, &inside["y"])?;
        let [left, top, width, height] = window;
        if !(left..left + width).contains(&x) || !(top..top + height).contains(&y) {
            return Err(failed("that place is outside its window: scroll to it"));
        }
        Ok((x, y))
    }

    /// Of the window in front: its pixels for each of the page's.
    fn scale(&self) -> f64 {
        let front = desktop::foreground_window();
        let windows = self.0.windows().into_values();
        windows
            .filter(|w| w.hwnd().is_ok_and(|hwnd| hwnd.0 as isize == front))
            .find_map(|w| w.scale_factor().ok())
            .unwrap_or(1.0)
    }

    fn nexus_in_front(&self) -> Result<(), PortError> {
        if desktop::foreground_process() != std::process::id() {
            return Err(failed("no Nexus window is in front: open one first"));
        }
        Ok(())
    }

    async fn state(&self) -> Result<Value, PortError> {
        let app = &self.0;
        let test = app.state::<TestMcp>();
        let (fakes, scenario) = test.fakes().ok_or_else(super::off)?;
        let store = app.state::<Arc<dyn Store>>();
        // Only this run's: the person's own History before `start` is none of the test's business (RNF-07).
        let since = test.started_at_ms().ok_or_else(super::off)? as i64;
        let mut history = store.history().await?;
        history.retain(|entry| entry.saved_at >= since);
        history.truncate(HISTORY_ROWS);
        let modules = app.state::<Registry>().read().unwrap().list();
        // Every meeting followed now (asking, recording, processing), and what the prompt window asks.
        let has_key = app
            .try_state::<Deepgram>()
            .is_some_and(|d| !d.key_missing());
        let (meetings, prompts) = {
            let state = app.state::<MeetingsState>();
            let meetings = state.lock().unwrap();
            (overview::now(&meetings, has_key), meetings.prompts())
        };
        let bar = match self.bar_open() {
            true => test.bar.get(),
            false => closed(),
        };
        let studyaid = studyaid::state(app).await;
        Ok(json!({
            "bar": bar,
            "scenario": scenario,
            "servers": app.state::<Session>().mcp.targets(),
            "fakesReceived": fakes.received(),
            "modules": modules,
            "sync": crate::commands::sync::list(app),
            "history": history,
            "meetings": meetings,
            "meetingPrompts": prompts,
            "notifications": test.notices.list(),
            "studyaid": studyaid,
        }))
    }

    fn logs(&self) -> Result<String, PortError> {
        let dir = self.0.path().app_log_dir().map_err(failed)?;
        let newest = fs::read_dir(&dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| e.path().extension().is_some_and(|x| x == "log"))
            .max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok());
        let Some(file) = newest else {
            return Ok(format!("No log file in {}", dir.display()));
        };
        let text = fs::read_to_string(file.path()).map_err(failed)?;
        let lines: Vec<&str> = text.lines().collect();
        Ok(lines[lines.len().saturating_sub(LOG_LINES)..].join("\n"))
    }
}

impl<R: Runtime> ServerHandler for Tester<R> {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(tools()))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let args = Value::Object(request.arguments.unwrap_or_default());
        let test = self.0.state::<TestMcp>();
        let call = async {
            let _turn = test.calls.lock().await;
            self.call(&request.name, &args).await
        };
        let result = tokio::time::timeout(CALL_LIMIT, call)
            .await
            .unwrap_or_else(|_| Err(failed(format!("{} took over 20 s", request.name))));
        Ok(match result {
            Ok(content) => CallToolResult::success(content),
            Err(e) => CallToolResult::error(vec![ContentBlock::text(e.to_string())]),
        }
        .into())
    }
}

/// Each element with the window it is in: the last one with no depth.
fn targets(nodes: &[desktop::Node]) -> Vec<Target> {
    let mut window = [0; 4];
    let mut target = |node: &desktop::Node| {
        if node.depth == 0 {
            window = node.rect;
        }
        [node.rect, window]
    };
    nodes.iter().map(&mut target).collect()
}

/// One line per element, indented by depth: `[ref] role "name" #automationId (x,y wxh) focused disabled`.
fn render(nodes: &[desktop::Node]) -> String {
    let line = |(i, n): (usize, &desktop::Node)| {
        let [x, y, w, h] = n.rect;
        let id = if n.automation_id.is_empty() {
            String::new()
        } else {
            format!(" #{}", n.automation_id)
        };
        let focused = if n.focused { " focused" } else { "" };
        let disabled = if n.enabled { "" } else { " disabled" };
        format!(
            "{}[{i}] {} {:?}{id} ({x},{y} {w}x{h}){focused}{disabled}",
            "  ".repeat(n.depth),
            n.role,
            n.name
        )
    };
    nodes
        .iter()
        .enumerate()
        .map(line)
        .collect::<Vec<_>>()
        .join("\n")
}

pub(super) async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, PortError> + Send + 'static,
) -> Result<T, PortError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(failed)?
}

fn waited(args: &Value) -> Duration {
    let wait = args["timeout_ms"].as_u64().unwrap_or(10_000);
    Duration::from_millis(wait).min(MAX_WAIT)
}

fn closed() -> Value {
    json!({ "state": "closed" })
}

fn failed(e: impl std::fmt::Display) -> PortError {
    PortError::Failed(e.to_string())
}
