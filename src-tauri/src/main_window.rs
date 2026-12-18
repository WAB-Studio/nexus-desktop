//! The full window (RF-07): created when it is opened (tray, a notification's Edit) and destroyed when it is
//! closed, so nothing of it stays in memory at rest (RNF-02).
//! Each app's website runs in its own child webview `web-<module>` laid over the window's content area (RF-08).
//! No capability names those webviews, so no website reaches a Tauri command (RNF-08); only studyAid,
//! the local app, gets its voice (capabilities/studyaid.json). A page studyAid opens in a new tab shows in its
//! own tab over it (`web_tab`, RF-34).

use std::collections::HashMap;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::webview::cookie::{SameSite, time};
use tauri::webview::{Cookie, NewWindowResponse, WebviewBuilder};
use tauri::{
    App, AppHandle, Emitter, Listener, Manager, PhysicalPosition, PhysicalSize, Rect, Url, Webview,
    WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

use crate::adapters::session::Session;
use crate::adapters::supabase::session_cookies;
use crate::adapters::windows::webview_keys::{self, ShellKey};
use crate::adapters::windows::{webview_load, webview_mic};
use crate::commands::modules::Registry;
use crate::core::module::ModuleView;
use crate::modules::studyaid::{self, server::StudyAidError, voice};
use crate::placement::Placement;
use crate::testing::TestMcp;
use crate::{web_tab, web_zoom};

pub const LABEL: &str = "main";
/// F6 inside a website: the shell puts the keyboard on the sidebar (RNF-16).
const FOCUS_SIDEBAR: &str = "focus-sidebar";
/// Ctrl+B inside a website: the shell collapses or shows its sidebar (RF-07).
const TOGGLE_SIDEBAR: &str = "toggle-sidebar";
/// `Loaded`: the window shows the website once it loaded, or says it couldn't.
const WEB_LOADED: &str = "web-loaded";
/// Rust-side request to open the window, with an optional view.
pub const OPEN_REQUESTED: &str = "main-window-open-requested";
/// To the window, with the view (a sidebar entry's id) to show.
const NAVIGATE: &str = "navigate";
/// To the window, with `true` when signed in (RNF-05): signed out it shows only the sign-in.
const SESSION_CHANGED: &str = "session-changed";
/// A website's webview label: this and its module.
pub const WEB: &str = "web-";
/// How often to look for open websites while none is.
const IDLE_CHECK: Duration = Duration::from_secs(60);
/// `@supabase/ssr`'s default lifetime for its cookie.
const COOKIE_DAYS: i64 = 400;
const WIDTH: f64 = 1200.0;
const HEIGHT: f64 = 800.0;

/// The content area, in physical pixels of the window.
#[derive(Deserialize)]
pub struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// Module → whether its website's last page load worked; absent while the first one is on its way (RF-08).
#[derive(Default)]
struct Loads(std::sync::Mutex<HashMap<String, bool>>);

/// To the window, `{ module, ok }`, when a website finished loading a page.
#[derive(Clone, Serialize)]
struct Loaded {
    module: String,
    ok: bool,
}

/// Reaches the UI as `{ code, detail }`.
#[derive(Debug, Serialize, thiserror::Error)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum ViewError {
    #[error("module without a website: {0}")]
    NoWebsite(String),
    #[error("webview: {0}")]
    Webview(String),
    /// The websites hold the person's real data, so none shows while the test MCP drives the app (RNF-07).
    #[error("hidden while the test MCP is on")]
    TestMode,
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
    let handle = app.handle().clone();
    // The test MCP's `open_main_window`: it can't call `open_view` itself, being generic over the runtime.
    app.listen(OPEN_REQUESTED, move |event| {
        match serde_json::from_str::<Option<String>>(event.payload()) {
            Ok(Some(view)) => open_view(&handle, &view),
            _ => open(&handle),
        }
    });
    app.manage(Placement::default());
    app.manage(Loads::default());
    app.manage(web_tab::Tabs::default());
    tauri::async_runtime::spawn(keep_signed_in(app.handle().clone()));
    tauri::async_runtime::spawn(follow_session(app.handle().clone()));
}

/// On sign-in, sign-out and every refresh (RNF-05): the window switches between the sign-in and the app, the
/// open websites get the new cookie at once and reload on sign-in; on sign-out they close.
async fn follow_session(app: AppHandle) {
    let mut tokens = app.state::<Session>().supabase.tokens();
    let mut signed_in = tokens.borrow().is_some();
    while tokens.changed().await.is_ok() {
        let now = tokens.borrow_and_update().is_some();
        if let Err(e) = app.emit_to(LABEL, SESSION_CHANGED, now) {
            log::warn!("session change not sent to the window: {e}");
        }
        if now {
            // A network call: done before the lock, so it never holds up placing a website.
            let sites: Vec<Url> = webs(&app)
                .iter()
                .filter_map(|webview| website(&app, &webview.label()[WEB.len()..]).ok())
                .collect();
            if !sites.is_empty() {
                sign_in(&app, &sites).await;
            }
        }
        let placement = app.state::<Placement>();
        let _placing = placement.hold().await;
        let open = webs(&app);
        if !now {
            app.state::<Loads>().0.lock().unwrap().clear();
            open.iter().for_each(|webview| {
                if let Err(e) = webview.close() {
                    log::warn!("website not closed on sign-out: {e}");
                }
            });
        } else if !signed_in {
            for webview in &open {
                if let Err(e) = webview.reload() {
                    log::warn!("website not reloaded after sign-in: {e}");
                }
            }
        }
        signed_in = now;
    }
}

/// Launching Nexus, a second launch, the tray icon or "Open Nexus": brings the window to the front, creating it if it was closed.
pub fn open(app: &AppHandle) {
    open_page(app, "index.html");
}

/// Opens the window on the Inbox with that delivery's edit card (RF-12, a notification's Edit). An open window
/// gets `inbox-edit`; a new one reads it from its address, since it isn't listening yet.
pub fn open_inbox_edit(app: &AppHandle, id: &str, event: impl FnOnce()) {
    // `get_window`, not `get_webview_window`: with a website open the window holds several webviews.
    if app.get_window(LABEL).is_some() {
        open(app);
        event();
    } else {
        open_page(app, &format!("index.html?edit={id}"));
    }
}

/// Opens the window on a view: a native entry (`settings`, `inbox`…) or a module's id. An open window gets
/// `navigate`; a new one reads it from its address, so only a plain id is taken.
pub fn open_view(app: &AppHandle, view: &str) {
    let id = |c: char| c.is_ascii_alphanumeric() || c == '_' || c == '-';
    if view.is_empty() || !view.chars().all(id) {
        open(app);
    } else if app.get_window(LABEL).is_some() {
        open(app);
        if let Err(e) = app.emit_to(LABEL, NAVIGATE, view) {
            log::warn!("main window not moved to its view: {e}");
        }
    } else {
        open_page(app, &format!("index.html?view={view}"));
    }
}

/// On the main thread, whoever asks (tray, a notification, a second launch, the bar).
fn open_page(app: &AppHandle, page: &str) {
    let (handle, page) = (app.clone(), page.to_string());
    let queued = app.run_on_main_thread(move || {
        let opened = match handle.get_window(LABEL) {
            Some(window) => window
                .show()
                .and(window.unminimize())
                .and(window.set_focus()),
            None => create(&handle, &page),
        };
        if let Err(e) = opened {
            log::warn!("main window not shown: {e}");
        }
    });
    if let Err(e) = queued {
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
        // Nexus's own UI never zooms (RF-63): WebView2's Ctrl +/−/0 and Ctrl+wheel stay off, as in every window.
        .zoom_hotkeys_enabled(false)
        .build()?;
    crate::look::dress_main(app, &window);
    let handle = app.clone();
    window.on_window_event(move |event| {
        // A plain close left the window registered with its websites alive (RNF-02), and the next open then
        // clashed with its label: the websites close first, then the window is destroyed with its own page.
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            for webview in webs(&handle) {
                if let Err(e) = webview.close() {
                    log::warn!("website not closed with the window: {e}");
                }
            }
            if let Some(window) = handle.get_window(LABEL)
                && let Err(e) = window.destroy()
            {
                log::warn!("main window not destroyed: {e}");
            }
        }
        // RF-28: a recording's notification shows while the window is minimized or closed.
        if let WindowEvent::Resized(_) | WindowEvent::Focused(_) = event
            && let Some(window) = handle.get_window(LABEL)
        {
            let away = window.is_minimized().unwrap_or(false);
            crate::modules::meetings::notification::main_window(&handle, away);
        }
        // RF-06: Ctrl+Space goes back to other apps when the window loses the focus, even if the field's blur doesn't
        // arrive.
        if let WindowEvent::Focused(false) | WindowEvent::Destroyed = event {
            crate::dictation::field(&handle, LABEL, false);
        }
        if let WindowEvent::Destroyed = event {
            crate::modules::meetings::notification::main_window(&handle, true);
            // Its websites went with it.
            handle.state::<Loads>().0.lock().unwrap().clear();
            // studyAid's view goes with the window (RNF-02); studyAid keeps running.
            let handle = handle.clone();
            tauri::async_runtime::spawn(async move { studyaid::server::stop(&handle).await });
        }
    });
    window.set_focus()
}

/// Shows `module`'s website over `bounds`, creating it signed in the first time; the others are hidden.
/// Until its first page loaded it stays hidden, so the window's loading state shows: `None` while loading, else
/// whether it loaded (RF-08). The window calls again on `web-loaded`. A later call, for this module or another,
/// wins: this one then places nothing and answers `None`.
pub async fn show_web(
    app: &AppHandle,
    module: &str,
    bounds: Bounds,
    focus: bool,
) -> Result<Option<bool>, ViewError> {
    let placement = app.state::<Placement>();
    if app.state::<TestMcp>().testing() {
        let ready = async { Ok::<_, ViewError>(()) };
        placement
            .run(None, || hide_others(app, None), ready, async |()| Ok(()))
            .await?;
        return Err(ViewError::TestMode);
    }
    let label = format!("{WEB}{module}");
    let local = matches!(view(app, module), Some(ModuleView::Local));
    // Slow work, outside the placing lock: switching to another app meanwhile places it at once.
    let prepare = async {
        if local {
            // Waits for the app to start (minutes the first time).
            return Ok::<_, ViewError>(studyaid::server::start(app).await?);
        }
        let site = website(app, module)?;
        // A network call, before the new webview loads so it opens signed in.
        if app.get_webview(&label).is_none() {
            sign_in(app, std::slice::from_ref(&site)).await;
            // RF-72: a Nodex note the bar asked for before Nodex's view was made.
            return Ok(crate::nexus_views::first_page(app, module).unwrap_or(site));
        }
        Ok(site)
    };
    let shown = placement
        .run(
            Some(module),
            // First, so the last site never stays over this one while it starts, loads or fails (RF-07).
            || hide_others(app, Some(&label)),
            prepare,
            async |site| place(app, module, &label, local, site, bounds, focus),
        )
        .await?;
    // Started for a view since left: it keeps running only for studyAid's idle time.
    if local && !placement.wants(module) {
        studyaid::server::left(app);
    }
    Ok(shown.flatten())
}

/// A native view is selected.
pub async fn hide_webs(app: &AppHandle) -> Result<(), ViewError> {
    let ready = async { Ok::<_, ViewError>(()) };
    let hide = || {
        hide_others(app, None);
        studyaid::server::left(app);
    };
    app.state::<Placement>()
        .run(None, hide, ready, async |()| Ok(()))
        .await?;
    Ok(())
}

fn place(
    app: &AppHandle,
    module: &str,
    label: &str,
    local: bool,
    site: Url,
    bounds: Bounds,
    focus: bool,
) -> Result<Option<bool>, ViewError> {
    hide_others(app, Some(label));
    if !local {
        studyaid::server::left(app);
    }
    // Only the window's own UI asks for a website, so the window exists.
    let window = app
        .get_window(LABEL)
        .ok_or_else(|| ViewError::Webview("the main window is closed".into()))?;
    // Physical pixels, from the page's CSS pixels times its `devicePixelRatio`: that carries the display's scale
    // (logical bounds landed shifted right and down on a display not at 100 %, RF-08) and the window's own zoom
    // (RF-63).
    let rect = Rect {
        position: PhysicalPosition::new(bounds.x.round() as i32, bounds.y.round() as i32).into(),
        size: PhysicalSize::new(bounds.width.round() as u32, bounds.height.round() as u32).into(),
    };
    let webview = match app.get_webview(label) {
        // Opened again after it failed: it loads again, from the address it has now (studyAid's may be new).
        Some(webview) if app.state::<Loads>().0.lock().unwrap().get(module) == Some(&false) => {
            app.state::<Loads>().0.lock().unwrap().remove(module);
            webview.navigate(site.clone())?;
            webview
        }
        Some(webview) => webview,
        None => {
            // RF-63: WebView2's own Ctrl +/− and Ctrl+wheel; `web_zoom` steps, saves and restores it.
            let builder = WebviewBuilder::new(label, WebviewUrl::External(site.clone()))
                .zoom_hotkeys_enabled(true);
            // Its own address (studyAid: the voice is granted to that origin; a website: https, and the Supabase
            // project its sign-in may go through) stays inside; any other link opens in the default browser.
            // `window.open` never makes a popup, whose later navigation nothing would filter: an address it keeps
            // loads in place, or for studyAid in its tab (its manual needs its key cookie, which the browser lacks);
            // any other goes to the browser. The sites sign in by email code or Nexus's cookie, never through a popup.
            let inside = site.origin();
            let supabase = Url::parse(&app.state::<Session>().supabase.config().url)
                .map(|url| url.origin())
                .ok();
            let keep = move |url: &Url| {
                (url.origin() == inside && (local || url.scheme() == "https"))
                    || (!local && Some(url.origin()) == supabase)
            };
            let keep_new = keep.clone();
            let (handle, opener) = (app.clone(), label.to_string());
            let builder = builder
                .on_navigation(move |url| keep(url) || open_outside(url))
                .on_new_window(move |url, _| {
                    log::info!("{opener}: new window asked for {}", url.path());
                    if !keep_new(&url) {
                        open_outside(&url);
                        return NewWindowResponse::Deny;
                    }
                    // Off WebView2's new-window callback, like the focus change in `focus_sidebar`.
                    let (handle, opener) = (handle.clone(), opener.clone());
                    tauri::async_runtime::spawn(async move {
                        if local {
                            web_tab::open(&handle, &opener[WEB.len()..], url).await;
                        } else if let Some(webview) = handle.get_webview(&opener)
                            && let Err(e) = webview.navigate(url)
                        {
                            log::warn!("link not opened in its website: {e}");
                        }
                    });
                    NewWindowResponse::Deny
                });
            // A website was signed in by `show_web`, before the lock. Only the page's own request opens studyAid's tab.
            let builder = match local {
                true => builder
                    .initialization_script(voice::BRIDGE)
                    .initialization_script(web_tab::NO_MIDDLE_CLICK),
                false => builder,
            };
            // A new webview loads from scratch, whatever an earlier one of this module did.
            app.state::<Loads>().0.lock().unwrap().remove(module);
            let webview = window.add_child(builder, rect.position, rect.size)?;
            webview.hide()?;
            shell_keys(app, &webview, module)?;
            web_zoom::follow(app, &webview, module)?;
            let (handle, module) = (app.clone(), module.to_string());
            webview_load::on_loaded(&webview, move |load| loaded(&handle, &module, load))?;
            if local {
                webview_mic::allow_microphone(&webview, site.clone())?;
            }
            webview
        }
    };
    webview.set_bounds(rect)?;
    // RF-34: studyAid's tab, when open, covers the same area; whichever of the two is chosen shows, the other waits
    // hidden.
    let tab = app.get_webview(&web_tab::label(label));
    if let Some(tab) = &tab {
        tab.set_bounds(rect)?;
    }
    let state = app.state::<Loads>().0.lock().unwrap().get(module).copied();
    if state == Some(true) {
        let (front, back) = match &tab {
            Some(tab) if web_tab::in_front(app, module) => (tab, Some(&webview)),
            _ => (&webview, tab.as_ref()),
        };
        if let Some(back) = back {
            back.hide()?;
        }
        front.show()?;
        if focus {
            front.set_focus()?;
        }
    } else {
        webview.hide()?;
        if let Some(tab) = &tab {
            tab.hide()?;
        }
    }
    Ok(state)
}

fn loaded(app: &AppHandle, module: &str, load: webview_load::Load) {
    let ok = load.ok;
    // A shown page that a failed navigation left in place (a link sent to the browser, a download) is still the
    // page: counted as failed, the next placing (a resize, the sidebar, an app switch) loaded the site again and
    // the page lost its state, a website's privacy mode included (RF-08).
    let shown = app.state::<Loads>().0.lock().unwrap().get(module) == Some(&true);
    if !ok && !load.replaced && shown {
        log::info!("{module}'s website kept its page after a navigation that did not load");
        return;
    }
    if !ok {
        log::warn!(
            "{module}'s website did not load: HTTP {} at {}",
            load.status,
            load.path
        );
        // An older studyAid has no unlock address, or refuses the key: its root once instead (RF-34).
        if load.path == studyaid::server::UNLOCK_PATH
            && let Some(webview) = app.get_webview(&format!("{WEB}{module}"))
            && let Ok(mut root) = webview.url()
        {
            root.set_path("/");
            root.set_query(None);
            if webview.navigate(root).is_ok() {
                return;
            }
        }
    }
    app.state::<Loads>()
        .0
        .lock()
        .unwrap()
        .insert(module.to_string(), ok);
    let event = Loaded {
        module: module.to_string(),
        ok,
    };
    if let Err(e) = app.emit_to(LABEL, WEB_LOADED, event) {
        log::warn!("website load not sent to the window: {e}");
    }
}

/// A web link the embedded site left by: the default browser opens it. Always `false`, for `on_navigation`.
pub fn open_outside(url: &Url) -> bool {
    if matches!(url.scheme(), "https" | "http" | "mailto")
        && let Err(e) = tauri_plugin_opener::open_url(url.as_str(), None::<&str>)
    {
        log::warn!("link not opened in the browser: {e}");
    }
    false
}

/// F6, Ctrl+B and Ctrl 0 inside `module`'s website or its tab.
pub fn shell_keys(app: &AppHandle, webview: &Webview, module: &str) -> tauri::Result<()> {
    let (handle, module) = (app.clone(), module.to_string());
    webview_keys::on_shell_keys(webview, move |key| match key {
        ShellKey::F6 => focus_sidebar(&handle),
        ShellKey::CtrlB => toggle_sidebar(&handle),
        ShellKey::Ctrl0 => {
            if let Err(e) = web_zoom::reset(&handle, &module, &format!("{WEB}{module}")) {
                log::warn!("{module}'s zoom not reset: {e}");
            }
        }
    })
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

fn toggle_sidebar(app: &AppHandle) {
    // The keyboard stays in the website.
    if let Err(e) = app.emit_to(LABEL, TOGGLE_SIDEBAR, ()) {
        log::warn!("sidebar toggle not sent to the window: {e}");
    }
}

/// Every site but `keep` and its tab; one that fails to hide is logged and the rest still are.
fn hide_others(app: &AppHandle, keep: Option<&str>) {
    let kept =
        |label: &str| keep.is_some_and(|keep| label == keep || label == web_tab::label(keep));
    for webview in webs(app).iter().filter(|w| !kept(w.label())) {
        if let Err(e) = webview.hide() {
            log::warn!("website {} not hidden: {e}", webview.label());
        }
    }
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
            if !sites.is_empty() {
                log::warn!("websites open without the Nexus session: {e}");
            }
            return None;
        }
    };
    // Every webview of the app shares one cookie store; the main one exists while a website is open.
    let Some(store) = app.get_webview(LABEL) else {
        log::warn!("session cookie not written: the main window is closed");
        return None;
    };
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
