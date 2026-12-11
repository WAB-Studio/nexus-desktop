//! Keys Nexus takes from a website's WebView2 before the page sees them (RNF-16).

use tauri::Webview;
use webview2_com::AcceleratorKeyPressedEventHandler;
use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_KEY_EVENT_KIND, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetKeyState, VK_0, VK_B, VK_CONTROL, VK_F6, VK_NUMPAD0,
};

/// A key of the shell's that a website never gets.
pub enum ShellKey {
    /// Windows' "next pane" key: back to the sidebar, so no website can keep the focus.
    F6,
    /// Collapse or show the sidebar (RF-07).
    CtrlB,
    /// Back to 100 % (RF-63): WebView2's own Ctrl 0 returns to the zoom Nexus last set, not to 100 %.
    Ctrl0,
}

/// Calls `on_press` on a [`ShellKey`] while the keyboard is inside `webview`; the page never gets it.
pub fn on_shell_keys(
    webview: &Webview,
    on_press: impl Fn(ShellKey) + Send + 'static,
) -> tauri::Result<()> {
    webview.with_webview(move |platform| {
        let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
            let mut key = 0;
            unsafe {
                args.KeyEventKind(&mut kind)?;
                args.VirtualKey(&mut key)?;
            }
            if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN {
                return Ok(());
            }
            // The high bit of GetKeyState is set while the key is down.
            let ctrl = unsafe { GetKeyState(i32::from(VK_CONTROL.0)) } < 0;
            let shell_key = match key {
                k if k == u32::from(VK_F6.0) => ShellKey::F6,
                k if k == u32::from(VK_B.0) && ctrl => ShellKey::CtrlB,
                k if (k == u32::from(VK_0.0) || k == u32::from(VK_NUMPAD0.0)) && ctrl => {
                    ShellKey::Ctrl0
                }
                _ => return Ok(()),
            };
            unsafe { args.SetHandled(true)? };
            on_press(shell_key);
            Ok(())
        }));
        let mut token = 0;
        if let Err(e) = unsafe {
            platform
                .controller()
                .add_AcceleratorKeyPressed(&handler, &mut token)
        } {
            log::warn!("shell keys not taken from the website: {e}");
        }
    })
}
