//! When a website's WebView2 finished loading a page, and whether it could (RF-08).

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use tauri::{Url, Webview};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2NavigationCompletedEventArgs2;
use webview2_com::{ContentLoadingEventHandler, NavigationCompletedEventHandler, take_pwstr};
use windows::core::{BOOL, Interface, PWSTR};

/// How a page load ended.
pub struct Load {
    /// `false` when it couldn't load (no network, DNS, an HTTP error…).
    pub ok: bool,
    /// Whether it put a new document on screen. A navigation cancelled (a link sent to the browser, a newer
    /// navigation, `window.stop`) or turned into a download fails without one: the page on screen is untouched.
    pub replaced: bool,
    /// The HTTP status, 0 when no answer came.
    pub status: i32,
    /// The page's path, without its query: that may carry a key.
    pub path: String,
}

/// Calls `on_done` each time a page of `webview` finished loading or failed to.
pub fn on_loaded(webview: &Webview, on_done: impl Fn(Load) + Send + 'static) -> tauri::Result<()> {
    webview.with_webview(move |platform| {
        // The last navigation whose document started loading; navigation ids start at 1.
        let content = Arc::new(AtomicU64::new(0));
        let loading = content.clone();
        let started = ContentLoadingEventHandler::create(Box::new(move |_, args| {
            let mut id = 0;
            if let Some(args) = args {
                unsafe { args.NavigationId(&mut id)? };
                loading.store(id, Ordering::Relaxed);
            }
            Ok(())
        }));
        let handler = NavigationCompletedEventHandler::create(Box::new(move |sender, args| {
            let Some(args) = args else { return Ok(()) };
            let mut success = BOOL::default();
            unsafe { args.IsSuccess(&mut success)? };
            let mut id = 0;
            unsafe { args.NavigationId(&mut id)? };
            let mut status = 0;
            if let Ok(args) = args.cast::<ICoreWebView2NavigationCompletedEventArgs2>() {
                // Unread, the status stays 0 and the load counts as failed.
                let _ = unsafe { args.HttpStatusCode(&mut status) };
            }
            let mut source = PWSTR::null();
            let path = sender
                .filter(|core| unsafe { core.Source(&mut source) }.is_ok())
                .and_then(|_| Url::parse(&take_pwstr(source)).ok())
                .map(|url| url.path().to_string())
                .unwrap_or_default();
            on_done(Load {
                ok: success.as_bool(),
                replaced: content.load(Ordering::Relaxed) == id,
                status,
                path,
            });
            Ok(())
        }));
        let (mut loading_token, mut token) = (0, 0);
        let added = unsafe {
            platform.controller().CoreWebView2().and_then(|core| {
                core.add_ContentLoading(&started, &mut loading_token)?;
                core.add_NavigationCompleted(&handler, &mut token)
            })
        };
        if let Err(e) = added {
            log::warn!("website load not followed: {e}");
        }
    })
}
