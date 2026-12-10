//! The full window (RF-07): created when it is opened (tray, a notification's Edit) and destroyed when it is
//! closed, so nothing of it stays in memory at rest (RNF-02).
//! Each app's website runs in its own child webview `web-<module>` laid over the window's content area (RF-08).
//! No capability names those webviews, so no website reaches a Tauri command (RNF-08); only studyAid,
//! the local app, gets its voice (capabilities/studyaid.json).

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::webview::cookie::{SameSite, time};
use tauri::webview::{Cookie, WebviewBuilder};
use tauri::{
    App, AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, Webview, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};
use tokio::sync::Mutex;

use crate::adapters::session::Session;
use crate::adapters::supabase::session_cookies;
use crate::adapters::windows::webview_keys;
use crate::commands::modules::Registry;
use crate::core::module::ModuleView;
use crate::modules::studyaid::{self, server::StudyAidError, voice};

pub const LABEL: &str = "main";
/// F6 inside a website: the shell puts the keyboard on the sidebar (RNF-16).
const FOCUS_SIDEBAR: &str = "focus-sidebar";
const WEB: &str = "web-";
/// How often to look for open websites while none is.
const IDLE_CHECK: Duration = Duration::from_secs(60);
/// `@supabase/ssr`'s default lifetime for its cookie.
const COOKIE_DAYS: i64 = 400;
const WIDTH: f64 = 1200.0;
const HEIGHT: f64 = 800.0;

/// The content area, in logical pixels of the window.
#[derive(Deserialize)]
pub struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// Keeps two calls from creating the same webview.
struct Placing(Mutex<()>);

/// Reaches the UI as `{ code, detail }`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum ViewError {
    #[error("module without a website: {0}")]
    NoWebsite(String),
    #[error("webview: {0}")]
    Webview(String),
    #[serde(untagged)]
    #[error(transparent)]
    StudyAid(#[from] StudyAidError),
}

impl From<tauri::Error> for ViewError {
    fn from(e: tauri::Error) -> Self {
        Self::Webview(e.to_string())
    }
}

pub fn setup(app: &App) {
    app.manage(Placing(Mutex::new(())));
    tauri::async_runtime::spawn(keep_signed_in(app.handle().clone()));
}

/// "Open Nexus" in the tray: brings the window to the front, creating it if it was closed.
pub fn open(app: &AppHandle) {
    open_page(app, "index.html");
}

/// Opens the window on the Inbox with that delivery's edit card (RF-12, a notification's Edit). An open window
/// gets `inbox-edit`; a new one reads it from its address, since it isn't listening yet.
pub fn open_inbox_edit(app: &AppHandle, id: &str, event: impl FnOnce()) {
    if app.get_webview_window(LABEL).is_some() {
        open(app);
        event();
    } else {
        open_page(app, &format!("index.html?edit={id}"));
    }
}

fn open_page(app: &AppHandle, page: &str) {
    let opened = match app.get_webview_window(LABEL) {
        Some(window) => window.unminimize().and(window.set_focus()),
        None => create(app, page),
    };
    if let Err(e) = opened {
        log::warn!("main window not shown: {e}");
    }
}

fn create(app: &AppHandle, page: &str) -> tauri::Result<()> {
    // Its websites are child webviews and close with it; the next window starts on its first entry.
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App(page.into()))
        .title(crate::i18n::text("app.name"))
        .inner_size(WIDTH, HEIGHT)
        // Mica shows through where there is one (`look.rs`); otherwise the page paints its own background.
        .transparent(true)
        .build()?;
    crate::look::dress_main(app, &window);
    let handle = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            // studyAid's server goes with its view (RNF-02).
            let handle = handle.clone();
            tauri::async_runtime::spawn(async move { studyaid::server::stop(&handle).await });
        }
    });
    window.set_focus()
}

/// Shows `module`'s website over `bounds`, creating it signed in the first time; the others are hidden.
pub async fn show_web(
    app: &AppHandle,
    module: &str,
    bounds: Bounds,
    focus: bool,
) -> Result<(), ViewError> {
    let placing = app.state::<Placing>();
    let _placing = placing.0.lock().await;
    place(app, module, bounds, focus).await
}

/// A native view is selected.
pub async fn hide_webs(app: &AppHandle) -> Result<(), ViewError> {
    let placing = app.state::<Placing>();
    let _placing = placing.0.lock().await;
    for webview in webs(app) {
        webview.hide()?;
    }
    studyaid::server::left(app);
    Ok(())
}

async fn place(
    app: &AppHandle,
    module: &str,
    bounds: Bounds,
    focus: bool,
) -> Result<(), ViewError> {
    let local = matches!(view(app, module), Some(ModuleView::Local));
    let site = match local {
        // Waits for the app to start (minutes the first time), holding the lock so calls stay in order.
        true => studyaid::server::start(app).await?,
        false => website(app, module)?,
    };
    let label = format!("{WEB}{module}");
    for other in webs(app).iter().filter(|w| w.label() != label) {
        other.hide()?;
    }
    if !local {
        studyaid::server::left(app);
    }
    let rect = Rect {
        position: LogicalPosition::new(bounds.x, bounds.y).into(),
        size: LogicalSize::new(bounds.width, bounds.height).into(),
    };
    let webview = match app.get_webview(&label) {
        Some(webview) => webview,
        None => {
            let builder = WebviewBuilder::new(&label, WebviewUrl::External(site.clone()));
            let builder = match local {
                // Its own address only: the voice is granted to that origin.
                true => {
                    let origin = site.origin();
                    builder
                        .on_navigation(move |url| url.origin() == origin)
                        .initialization_script(voice::BRIDGE)
                }
                false => {
                    sign_in(app, std::slice::from_ref(&site)).await;
                    // Websites only: Nexus's own pages carry the main window's commands.
                    builder.on_navigation(|url| url.scheme() == "https")
                }
            };
            // Only the window's own UI asks for a website, so the window exists.
            let window = app
                .get_window(LABEL)
                .ok_or_else(|| ViewError::Webview("the main window is closed".into()))?;
            let webview = window.add_child(builder, rect.position, rect.size)?;
            let app = app.clone();
            webview_keys::on_f6(&webview, move || focus_sidebar(&app))?;
            webview
        }
    };
    webview.set_bounds(rect)?;
    webview.show()?;
    if focus {
        webview.set_focus()?;
    }
    Ok(())
}

fn focus_sidebar(app: &AppHandle) {
    // Off WebView2's key callback, so the focus change doesn't run inside it.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Some(shell) = app.get_webview(LABEL)
            && let Err(e) = shell.set_focus().and(app.emit_to(LABEL, FOCUS_SIDEBAR, ()))
        {
            log::warn!("focus not moved to the sidebar: {e}");
        }
    });
}

fn webs(app: &AppHandle) -> Vec<Webview> {
    app.webviews()
        .into_values()
        .filter(|webview| webview.label().starts_with(WEB))
        .collect()
}

/// An enabled module's view.
fn view(app: &AppHandle, module: &str) -> Option<ModuleView> {
    let modules = app.state::<Registry>().read().unwrap().list();
    modules
        .into_iter()
        .find(|info| info.id == module && info.enabled)
        .map(|info| info.view)
}

fn website(app: &AppHandle, module: &str) -> Result<Url, ViewError> {
    match view(app, module) {
        Some(ModuleView::Web { url }) => Url::parse(url).ok(),
        _ => None,
    }
    .ok_or_else(|| ViewError::NoWebsite(module.to_string()))
}

/// While a website is open, writes a new session cookie before the last one expires.
async fn keep_signed_in(app: AppHandle) {
    loop {
        let sites: Vec<Url> = webs(&app)
            .iter()
            .filter_map(|webview| website(&app, &webview.label()[WEB.len()..]).ok())
            .collect();
        let wait = match sites.is_empty() {
            true => None,
            false => sign_in(&app, &sites).await,
        };
        tokio::time::sleep(wait.unwrap_or(IDLE_CHECK).max(IDLE_CHECK)).await;
    }
}

/// Writes Nexus's Supabase session as each site's `@supabase/ssr` cookie; returns when to write it again.
/// Signed out of Nexus, the sites show their own sign-in.
async fn sign_in(app: &AppHandle, sites: &[Url]) -> Option<Duration> {
    let session = app.state::<Session>();
    let token = match session.supabase.fresh_token().await {
        Ok(token) => token,
        Err(e) => {
            log::info!("websites open without the Nexus session: {e}");
            return None;
        }
    };
    // Every webview of the app shares one cookie store; the main one exists while a website is open.
    let store = app.get_webview(LABEL)?;
    for (name, value) in session_cookies(&session.supabase.config().url, &token) {
        for host in sites.iter().filter_map(Url::host_str) {
            let cookie = Cookie::build((name.clone(), value.clone().unwrap_or_default()))
                .domain(host.to_string())
                .path("/")
                .secure(true)
                .same_site(SameSite::Lax)
                .max_age(time::Duration::days(COOKIE_DAYS))
                .build();
            let written = match value {
                Some(_) => store.set_cookie(cookie),
                None => store.delete_cookie(cookie),
            };
            if let Err(e) = written {
                log::warn!("session cookie not written for {host}: {e}");
            }
        }
    }
    Some(token.renew_in())
}
