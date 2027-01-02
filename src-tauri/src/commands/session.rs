use std::sync::Arc;

use tauri::State;

use crate::adapters::session::Session;
use crate::adapters::store::SqlCipherStore;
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

/// What the views kept was this account's: it goes with the session.
#[tauri::command]
pub async fn logout(
    session: State<'_, Session>,
    db: State<'_, Arc<SqlCipherStore>>,
) -> Result<(), PortError> {
    let forgotten = db.forget_views();
    session.supabase.logout().await?;
    forgotten
}

#[tauri::command(async)]
pub fn session_status(session: State<Session>) -> Result<SessionStatus, PortError> {
    session.supabase.status()
}
