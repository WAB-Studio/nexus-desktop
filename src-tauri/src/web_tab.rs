//! RF-34: a page studyAid opens in a new tab (its manual) shows in studyAid's own area, in a second webview
//! `web-studyaid-tab` laid over the same bounds. The window's line above the area holds both tabs: choosing one shows
//! its webview and hides the other, so neither reloads; ✕ closes the second. One at a time: a new one replaces it.
//! No capability names the tab, so it reaches no Tauri command (RNF-08), and it gets no voice bridge.

use std::collections::HashMap;
use std::sync::Mutex;

use serde::Serialize;
use tauri::webview::{NewWindowResponse, WebviewBuilder};
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl};

use crate::main_window::{self, LABEL, WEB};
use crate::placement::Placement;
use crate::web_zoom;

/// To the main window, `{ module, tab }`: a tab opened, got its title or was chosen; `tab` is `null` once it closed.
const WEB_TAB: &str = "web-tab";

/// In studyAid's page and its tab: a middle click on a link never opens a tab, only the page's own request does.
/// Chromium opens the link as `auxclick`'s default action, so preventing it is enough.
pub const NO_MIDDLE_CLICK: &str = r#"addEventListener("auxclick", (e) => {
  if (e.button === 1 && e.target instanceof Element && e.target.closest("a[href], area[href]")) e.preventDefault();
}, true);"#;

/// Module → its open tab.
#[derive(Default)]
pub struct Tabs(Mutex<HashMap<String, Tab>>);

#[derive(Clone, Serialize)]
pub struct Tab {
    /// The page's title, empty until the page names itself.
    title: String,
    /// Whether the tab shows, rather than the website under it.
    front: bool,
}

#[derive(Clone, Serialize)]
struct Changed {
    module: String,
    tab: Option<Tab>,
}

/// The tab's label for the website's webview `web`.
pub fn label(web: &str) -> String {
    format!("{web}-tab")
}

/// `module`'s open tab, `None` without one.
pub fn tab(app: &AppHandle, module: &str) -> Option<Tab> {
    app.get_webview(&label(&format!("{WEB}{module}")))?;
    let tabs = app.state::<Tabs>();
    let tab = tabs.0.lock().unwrap().get(module).cloned();
    tab
}

/// Whether `module`'s tab shows rather than its website.
pub fn in_front(app: &AppHandle, module: &str) -> bool {
    tab(app, module).is_some_and(|tab| tab.front)
}

/// Shows `url` in `module`'s tab, over its website, creating the tab or replacing its page.
pub async fn open(app: &AppHandle, module: &str, url: Url) {
    if let Err(e) = try_open(app, module, url).await {
        log::warn!("{module}'s tab not opened: {e}");
    }
}

async fn try_open(app: &AppHandle, module: &str, url: Url) -> tauri::Result<()> {
    let placement = app.state::<Placement>();
    let _placing = placement.hold().await;
    let web = format!("{WEB}{module}");
    let (Some(window), Some(site)) = (app.get_window(LABEL), app.get_webview(&web)) else {
        return Ok(());
    };
    // Before the page loads, so its title comes after.
    set(
        app,
        module,
        Some(Tab {
            title: String::new(),
            front: true,
        }),
    );
    let tab = match app.get_webview(&label(&web)) {
        Some(tab) => {
            tab.navigate(url)?;
            tab
        }
        None => {
            let inside = url.origin();
            let builder = WebviewBuilder::new(label(&web), WebviewUrl::External(url))
                .zoom_hotkeys_enabled(true)
                .initialization_script(NO_MIDDLE_CLICK)
                // Only studyAid's own origin; any other link goes to the default browser, as from its page.
                .on_navigation({
                    let inside = inside.clone();
                    move |url| url.origin() == inside || main_window::open_outside(url)
                })
                // A new tab from the tab replaces its page.
                .on_new_window({
                    let (handle, tab) = (app.clone(), label(&web));
                    move |url, _| {
                        if url.origin() != inside {
                            main_window::open_outside(&url);
                            return NewWindowResponse::Deny;
                        }
                        // Off WebView2's new-window callback, like the website's own.
                        let (handle, tab) = (handle.clone(), tab.clone());
                        tauri::async_runtime::spawn(async move {
                            if let Some(tab) = handle.get_webview(&tab)
                                && let Err(e) = tab.navigate(url)
                            {
                                log::warn!("link not opened in the tab: {e}");
                            }
                        });
                        NewWindowResponse::Deny
                    }
                })
                .on_document_title_changed({
                    let (handle, module) = (app.clone(), module.to_string());
                    move |_, title| retitle(&handle, &module, title)
                });
            let bounds = site.bounds()?;
            let tab = window.add_child(builder, bounds.position, bounds.size)?;
            main_window::shell_keys(app, &tab, module)?;
            web_zoom::follow(app, &tab, module)?;
            tab
        }
    };
    if placement.wants(module) {
        site.hide()?;
        tab.show()?;
        tab.set_focus()?;
    } else {
        tab.hide()?;
    }
    Ok(())
}

/// A tab chosen in the window's line: `front` shows the tab, else the website. Nothing reloads.
pub async fn choose(app: &AppHandle, module: &str, front: bool) -> tauri::Result<()> {
    let placement = app.state::<Placement>();
    let _placing = placement.hold().await;
    let web = format!("{WEB}{module}");
    let (Some(site), Some(open)) = (app.get_webview(&web), tab(app, module)) else {
        return Ok(());
    };
    let Some(page) = app.get_webview(&label(&web)) else {
        return Ok(());
    };
    set(app, module, Some(Tab { front, ..open }));
    if placement.wants(module) {
        let (shown, hidden) = if front {
            (&page, &site)
        } else {
            (&site, &page)
        };
        hidden.hide()?;
        shown.show()?;
        shown.set_focus()?;
    }
    Ok(())
}

/// ✕: the tab closes and the website shows again as it was.
pub async fn close(app: &AppHandle, module: &str) -> tauri::Result<()> {
    let placement = app.state::<Placement>();
    let _placing = placement.hold().await;
    let web = format!("{WEB}{module}");
    if let Some(tab) = app.get_webview(&label(&web)) {
        tab.close()?;
    }
    set(app, module, None);
    if placement.wants(module)
        && let Some(site) = app.get_webview(&web)
    {
        site.show()?;
        site.set_focus()?;
    }
    Ok(())
}

fn retitle(app: &AppHandle, module: &str, title: String) {
    let front = {
        let tabs = app.state::<Tabs>();
        let front = tabs
            .0
            .lock()
            .unwrap()
            .get(module)
            .is_none_or(|tab| tab.front);
        front
    };
    set(app, module, Some(Tab { title, front }));
}

fn set(app: &AppHandle, module: &str, tab: Option<Tab>) {
    {
        let tabs = app.state::<Tabs>();
        let mut open = tabs.0.lock().unwrap();
        match &tab {
            Some(tab) => open.insert(module.to_string(), tab.clone()),
            None => open.remove(module),
        };
    }
    let event = Changed {
        module: module.to_string(),
        tab,
    };
    if let Err(e) = app.emit_to(LABEL, WEB_TAB, event) {
        log::warn!("tab not sent to the window: {e}");
    }
}
