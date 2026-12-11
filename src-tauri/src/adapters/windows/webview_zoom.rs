//! When a website's WebView2 zoom changed: the person's Ctrl +/−/0 or Ctrl+wheel, or Nexus's own (RF-63).

use tauri::Webview;
use webview2_com::ZoomFactorChangedEventHandler;

/// Calls `on_change` with the new factor (1.0 is 100 %) each time `webview`'s zoom changes.
pub fn on_changed(
    webview: &Webview,
    on_change: impl Fn(f64) + Send + 'static,
) -> tauri::Result<()> {
    webview.with_webview(move |platform| {
        let handler = ZoomFactorChangedEventHandler::create(Box::new(move |sender, _| {
            let Some(controller) = sender else {
                return Ok(());
            };
            let mut factor = 0.0;
            unsafe { controller.ZoomFactor(&mut factor)? };
            on_change(factor);
            Ok(())
        }));
        let mut token = 0;
        if let Err(e) = unsafe {
            platform
                .controller()
                .add_ZoomFactorChanged(&handler, &mut token)
        } {
            log::warn!("website zoom not followed: {e}");
        }
    })
}
