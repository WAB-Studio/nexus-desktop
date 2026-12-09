use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::adapters::session::{Session, Status};
use crate::adapters::supabase::SessionStatus;
use crate::ports::PortError;

#[tauri::command]
pub async fn send_login_code(session: State<'_, Session>, email: String) -> Result<(), PortError> {
    session.supabase.send_code(&email).await
}

#[tauri::command]
pub async fn login(
    session: State<'_, Session>,
    email: String,
    code: String,
) -> Result<SessionStatus, PortError> {
    session.supabase.login(&email, &code).await
}

#[tauri::command]
pub async fn logout(session: State<'_, Session>) -> Result<(), PortError> {
    session.logout().await
}

#[tauri::command]
pub fn session_status(session: State<Session>) -> Result<Status, PortError> {
    session.status()
}

/// MCP OAuth for one app: opens its sign-in page in the browser and waits for the approval.
#[tauri::command]
pub async fn connect_module(
    app: AppHandle,
    session: State<'_, Session>,
    module: String,
) -> Result<(), PortError> {
    session
        .mcp
        .connect(&module, |url| {
            let _ = app.opener().open_url(url, None::<&str>);
        })
        .await
}

/// For an app without OAuth (TimeLog): the key the person created there.
#[tauri::command]
pub fn set_module_key(
    session: State<Session>,
    module: String,
    key: String,
) -> Result<(), PortError> {
    session.mcp.set_key(&module, &key)
}
