//! The shared Supabase project: one sign-in for every app.

mod auth;
pub mod realtime;

pub use auth::{SessionStatus, SupabaseAuth, SupabaseConfig};
