//! A picture of a page as its webview draws it, whether or not its window shows: WebView2 draws it for the picture, which
//! `PrintWindow` can't have of a hidden window.

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::Deserialize;
use serde_json::json;
use tauri::WebviewWindow;
use tokio::sync::oneshot;
use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
use windows::core::HSTRING;

use crate::ports::PortError;

/// PNG of the page's first `width` by `height` CSS pixels, one of the picture's for each whatever the screen's scale.
pub async fn of(window: &WebviewWindow, width: u32, height: u32) -> Result<Vec<u8>, PortError> {
    #[derive(Deserialize)]
    struct Screenshot {
        data: String,
    }
    let scale = 1.0 / window.scale_factor().map_err(failed)?;
    let clip = json!({ "x": 0, "y": 0, "width": width, "height": height, "scale": scale });
    let asked = json!({ "format": "png", "captureBeyondViewport": true, "clip": clip });
    let asked = HSTRING::from(asked.to_string());
    let (answer, answered) = oneshot::channel();
    window
        .with_webview(move |platform| {
            let taken = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(
                move |status, answered: String| {
                    let _ = answer.send(status.map(|()| answered));
                    Ok(())
                },
            ));
            // SAFETY: plain COM calls on the thread the webview lives on.
            let asked = unsafe {
                platform.controller().CoreWebView2().and_then(|core| {
                    core.CallDevToolsProtocolMethod(
                        &HSTRING::from("Page.captureScreenshot"),
                        &asked,
                        &taken,
                    )
                })
            };
            if let Err(e) = asked {
                // Whoever waits learns when `taken` goes with its sender.
                log::warn!("page not drawn: {e}");
            }
        })
        .map_err(failed)?;
    let answer = answered.await.map_err(failed)?.map_err(failed)?;
    let Screenshot { data } = serde_json::from_str(&answer).map_err(failed)?;
    STANDARD.decode(data).map_err(failed)
}

fn failed(e: impl std::fmt::Display) -> PortError {
    PortError::Failed(e.to_string())
}
