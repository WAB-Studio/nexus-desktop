//! When a website's WebView2 finished loading a page, and whether it could (RF-08).

use tauri::Webview;
use webview2_com::NavigationCompletedEventHandler;
use windows::core::BOOL;

/// Calls `on_done` with `true` when a page of `webview` loaded and `false` when it couldn't (no network, DNS…).
pub fn on_loaded(webview: &Webview, on_done: impl Fn(bool) + Send + 'static) -> tauri::Result<()> {
    webview.with_webview(move |platform| {
        let handler = NavigationCompletedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut success = BOOL::default();
            unsafe { args.IsSuccess(&mut success)? };
            on_done(success.as_bool());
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
