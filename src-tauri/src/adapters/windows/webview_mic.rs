//! studyAid's page records its conversation turns with the browser's own microphone (RF-35): WebView2 would ask for it
//! on every start, so the microphone is granted to the page's own address, and only to it.

use tauri::{Url, Webview};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_PERMISSION_KIND, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
    COREWEBVIEW2_PERMISSION_STATE_ALLOW,
};
use webview2_com::{PermissionRequestedEventHandler, take_pwstr};
use windows::core::PWSTR;

/// Grants the microphone without asking when `webview`'s page at `origin` asks for it; anything else asks as before.
pub fn allow_microphone(webview: &Webview, origin: Url) -> tauri::Result<()> {
    webview.with_webview(move |platform| {
        let origin = origin.origin();
        let handler = PermissionRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
            unsafe { args.PermissionKind(&mut kind)? };
            let mut uri = PWSTR::null();
            unsafe { args.Uri(&mut uri)? };
            let own = Url::parse(&take_pwstr(uri)).is_ok_and(|url| url.origin() == origin);
            if kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE && own {
                unsafe { args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)? };
            }
            Ok(())
        }));
        let mut token = 0;
        let added = unsafe {
            platform
                .controller()
                .CoreWebView2()
                .and_then(|core| core.add_PermissionRequested(&handler, &mut token))
        };
        if let Err(e) = added {
            log::warn!("studyAid's microphone not granted ahead: {e}");
        }
    })
}
