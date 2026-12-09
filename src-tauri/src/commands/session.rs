use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::adapters::session::{Session, Status};
use crate::adapters::supabase::SessionStatus;
use crate::ports::PortError;

/// There is no `Session` while no `SecretStore` is registered (see `adapters::session::setup`).
fn session(app: &AppHandle) -> Result<State<'_, Session>, PortError> {
    app.try_state::<Session>()
        .ok_or_else(|| PortError::Unavailable("no secret store".into()))
}

#[tauri::command]
pub async fn send_login_code(app: AppHandle, email: String) -> Result<(), PortError> {
    session(&app)?.supabase.send_code(&email).await
}

#[tauri::command]
pub async fn login(
    app: AppHandle,
    email: String,
    code: String,
) -> Result<SessionStatus, PortError> {
    session(&app)?.supabase.login(&email, &code).await
}

#[tauri::command]
pub async fn logout(app: AppHandle) -> Result<(), PortError> {
    session(&app)?.logout().await
}

#[tauri::command]
pub fn session_status(app: AppHandle) -> Result<Status, PortError> {
    session(&app)?.status()
}

/// MCP OAuth for one app: opens its sign-in page in the browser and waits for the approval.
#[tauri::command]
pub async fn connect_module(app: AppHandle, module: String) -> Result<(), PortError> {
    session(&app)?
        .mcp
        .connect(&module, |url| {
            let _ = app.opener().open_url(url, None::<&str>);
        })
        .await
}

/// For an app without OAuth (TimeLog): the key the person created there.
#[tauri::command]
pub fn set_module_key(app: AppHandle, module: String, key: String) -> Result<(), PortError> {
    session(&app)?.mcp.set_key(&module, &key)
}
