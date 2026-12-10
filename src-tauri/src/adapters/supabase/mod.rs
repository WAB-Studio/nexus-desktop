//! The shared Supabase project: one sign-in for every app.

mod auth;
mod cookies;
pub mod realtime;

pub use auth::{FreshToken, SessionStatus, SupabaseAuth, SupabaseConfig};
pub use cookies::session_cookies;
