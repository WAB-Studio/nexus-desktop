//! Keys Nexus takes from a website's WebView2 before the page sees them (RNF-16).

use tauri::Webview;
use webview2_com::AcceleratorKeyPressedEventHandler;
use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_KEY_EVENT_KIND, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
};
use windows::Win32::UI::Input::KeyboardAndMouse::VK_F6;

/// Calls `on_press` on F6 (Windows' "next pane" key) while the keyboard is inside `webview`;
/// the page never gets it, so no website can keep the focus.
pub fn on_f6(webview: &Webview, on_press: impl Fn() + Send + 'static) -> tauri::Result<()> {
    webview.with_webview(move |platform| {
        let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
            let mut key = 0;
            unsafe {
                args.KeyEventKind(&mut kind)?;
                args.VirtualKey(&mut key)?;
            }
            if kind == COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN && key == u32::from(VK_F6.0) {
                unsafe { args.SetHandled(true)? };
                on_press();
            }
            Ok(())
        }));
        let mut token = 0;
        if let Err(e) = unsafe {
            platform
                .controller()
                .add_AcceleratorKeyPressed(&handler, &mut token)
        } {
            log::warn!("F6 not taken from the website: {e}");
        }
    })
}
