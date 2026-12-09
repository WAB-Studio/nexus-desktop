use tauri::{AppHandle, Manager, State};

use crate::adapters::session::Session;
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
    session(&app)?.supabase.logout().await
}

#[tauri::command]
pub fn session_status(app: AppHandle) -> Result<SessionStatus, PortError> {
    session(&app)?.supabase.status()
}
