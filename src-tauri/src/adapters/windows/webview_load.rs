//! When a website's WebView2 finished loading a page, and whether it could (RF-08).

use tauri::{Url, Webview};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2NavigationCompletedEventArgs2;
use webview2_com::{NavigationCompletedEventHandler, take_pwstr};
use windows::core::{BOOL, Interface, PWSTR};

/// How a page load ended.
pub struct Load {
    /// `false` when it couldn't load (no network, DNS, an HTTP error…).
    pub ok: bool,
    /// The HTTP status, 0 when no answer came.
    pub status: i32,
    /// The page's path, without its query: that may carry a key.
    pub path: String,
}

/// Calls `on_done` each time a page of `webview` finished loading or failed to.
pub fn on_loaded(webview: &Webview, on_done: impl Fn(Load) + Send + 'static) -> tauri::Result<()> {
    webview.with_webview(move |platform| {
        let handler = NavigationCompletedEventHandler::create(Box::new(move |sender, args| {
            let Some(args) = args else { return Ok(()) };
            let mut success = BOOL::default();
            unsafe { args.IsSuccess(&mut success)? };
            let mut status = 0;
            if let Ok(args) = args.cast::<ICoreWebView2NavigationCompletedEventArgs2>() {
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
                status,
                path,
            });
            Ok(())
        }));
        let mut token = 0;
        let added = unsafe {
            platform
                .controller()
                .CoreWebView2()
                .and_then(|core| core.add_NavigationCompleted(&handler, &mut token))
        };
        if let Err(e) = added {
            log::warn!("website load not followed: {e}");
        }
    })
}
