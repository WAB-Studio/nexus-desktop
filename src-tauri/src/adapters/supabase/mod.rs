//! The shared Supabase project: one sign-in for every app.

mod auth;

pub use auth::{SessionStatus, SupabaseAuth, SupabaseConfig};
