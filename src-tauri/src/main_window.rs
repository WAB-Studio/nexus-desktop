//! The full window (RF-07): hidden at startup, opened from the tray, and hidden, not closed, by its close button.
//! Each app's website runs in its own child webview `web-<module>` laid over the window's content area (RF-08).
//! No capability names those webviews, so no website reaches a Tauri command (RNF-08).

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::webview::cookie::{SameSite, time};
use tauri::webview::{Cookie, WebviewBuilder};
use tauri::{
    App, AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, Webview, WebviewUrl,
    WindowEvent,
};
use tokio::sync::Mutex;

use crate::adapters::session::Session;
use crate::adapters::supabase::session_cookies;
use crate::adapters::windows::webview_keys;
use crate::commands::modules::Registry;
use crate::core::module::ModuleView;

pub const LABEL: &str = "main";
/// F6 inside a website: the shell puts the keyboard on the sidebar (RNF-16).
const FOCUS_SIDEBAR: &str = "focus-sidebar";
const WEB: &str = "web-";
/// How often to look for open websites while none is.
const IDLE_CHECK: Duration = Duration::from_secs(60);
/// `@supabase/ssr`'s default lifetime for its cookie.
const COOKIE_DAYS: i64 = 400;

/// The content area, in logical pixels of the window.
#[derive(Clone, Copy, Deserialize)]
pub struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// The website on screen, recreated when the window opens again. The lock also keeps two calls from
/// creating the same webview.
struct Shown(Mutex<Option<(String, Bounds)>>);

/// Reaches the UI as `{ code, detail }`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum ViewError {
    #[error("module without a website: {0}")]
    NoWebsite(String),
    #[error("webview: {0}")]
    Webview(String),
}

impl From<tauri::Error> for ViewError {
    fn from(e: tauri::Error) -> Self {
        Self::Webview(e.to_string())
    }
}

pub fn setup(app: &App) {
    app.manage(Shown(Mutex::new(None)));
    let window = app
        .get_window(LABEL)
        .expect("the main window is declared in tauri.conf.json");
    let handle = app.handle().clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            // Nexus keeps running in the tray.
            api.prevent_close();
            hide(&handle);
        }
    });
    tauri::async_runtime::spawn(keep_signed_in(app.handle().clone()));
}

/// "Open Nexus" in the tray.
pub fn open(app: &AppHandle) {
    let window = app
        .get_window(LABEL)
        .expect("the main window lives as long as the app");
    if let Err(e) = window
        .show()
        .and(window.unminimize())
        .and(window.set_focus())
    {
        log::warn!("main window not shown: {e}");
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = app.state::<Shown>();
        let mut shown = state.0.lock().await;
        if let Some((module, bounds)) = shown.clone()
            && let Err(e) = place(&app, &mut shown, &module, bounds, false).await
        {
            log::warn!("{module} website not reopened: {e}");
        }
    });
}

/// Shows `module`'s website over `bounds`, creating it signed in the first time; the others are hidden.
pub async fn show_web(
    app: &AppHandle,
    module: &str,
    bounds: Bounds,
    focus: bool,
) -> Result<(), ViewError> {
    let shown = app.state::<Shown>();
    let mut shown = shown.0.lock().await;
    place(app, &mut shown, module, bounds, focus).await
}

/// A native view is selected.
pub async fn hide_webs(app: &AppHandle) -> Result<(), ViewError> {
    let shown = app.state::<Shown>();
    let mut shown = shown.0.lock().await;
    *shown = None;
    for webview in webs(app) {
        webview.hide()?;
    }
    Ok(())
}

async fn place(
    app: &AppHandle,
    shown: &mut Option<(String, Bounds)>,
    module: &str,
    bounds: Bounds,
    focus: bool,
) -> Result<(), ViewError> {
    let site = website(app, module)?;
    let label = format!("{WEB}{module}");
    for other in webs(app).iter().filter(|w| w.label() != label) {
        other.hide()?;
    }
    let rect = Rect {
        position: LogicalPosition::new(bounds.x, bounds.y).into(),
        size: LogicalSize::new(bounds.width, bounds.height).into(),
    };
    let webview = match app.get_webview(&label) {
        Some(webview) => webview,
        None => {
            sign_in(app, std::slice::from_ref(&site)).await;
            let builder = WebviewBuilder::new(&label, WebviewUrl::External(site))
                // Websites only: Nexus's own pages carry the main window's commands.
                .on_navigation(|url| url.scheme() == "https");
            let window = app
                .get_window(LABEL)
                .expect("the main window lives as long as the app");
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
    *shown = Some((module.to_string(), bounds));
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

fn hide(app: &AppHandle) {
    if let Some(window) = app.get_window(LABEL)
        && let Err(e) = window.hide()
    {
        log::warn!("main window not hidden: {e}");
    }
    // Each website holds a renderer process: none stays in memory with the window closed (RNF-02).
    for webview in webs(app) {
        let _ = webview.close();
    }
}

fn webs(app: &AppHandle) -> Vec<Webview> {
    app.webviews()
        .into_values()
        .filter(|webview| webview.label().starts_with(WEB))
        .collect()
}

fn website(app: &AppHandle, module: &str) -> Result<Url, ViewError> {
    let modules = app.state::<Registry>().read().unwrap().list();
    modules
        .into_iter()
        .find(|info| info.id == module && info.enabled)
        .and_then(|info| match info.view {
            ModuleView::Web { url } => Url::parse(url).ok(),
            ModuleView::Native => None,
        })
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
    // Every webview of the app shares one cookie store; the main one always exists.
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
