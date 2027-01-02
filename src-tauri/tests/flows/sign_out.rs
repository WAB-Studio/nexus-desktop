//! RNF-05: signing out is over on this PC at once, also with no connection, and the account's other sessions end when
//! Supabase answers.

use std::sync::{Arc, Mutex};

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::post;
use axum::{Json, Router};
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::ports::{PortError, SecretStore};
use serde_json::json;
use tauri::async_runtime::block_on;

use crate::common::FakeSecrets;

/// Whose sessions were ended, by the token each was asked with.
type Ended = Arc<Mutex<Vec<String>>>;

async fn supabase() -> (String, Ended) {
    let ended = Ended::default();
    let logout = async |State(ended): State<Ended>, headers: HeaderMap| {
        let token = headers["authorization"].to_str().unwrap();
        ended.lock().unwrap().push(token.into());
        StatusCode::NO_CONTENT
    };
    let refresh = async || {
        Json(json!({ "access_token": "new", "refresh_token": "r2", "expires_at": u32::MAX }))
    };
    let router = Router::new()
        .route("/auth/v1/logout", post(logout))
        .route("/auth/v1/token", post(refresh))
        .with_state(ended.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await });
    (url, ended)
}

/// Signed in, with a token that expires then.
fn signed_in(url: String, expires_at: u32) -> SupabaseAuth {
    let secrets = FakeSecrets::default();
    let session = json!({ "access_token": "old", "refresh_token": "r", "expires_at": expires_at, "email": null });
    secrets
        .set("supabase.session", &session.to_string())
        .unwrap();
    let publishable_key = "public".into();
    let config = SupabaseConfig {
        url,
        publishable_key,
    };
    SupabaseAuth::new(config, Arc::new(secrets))
}

#[test]
fn signing_out_needs_no_connection_and_ends_the_rest_when_supabase_answers() {
    block_on(async {
        let (url, ended) = supabase().await;
        // An expired token still ends them: after a night asleep, as well.
        for (expires_at, asked_with) in [(u32::MAX, "Bearer old"), (0, "Bearer new")] {
            let auth = signed_in(url.clone(), expires_at);
            assert_eq!(auth.logout().await.ok(), Some(()));
            assert!(!auth.status().unwrap().signed_in);
            assert_eq!(std::mem::take(&mut *ended.lock().unwrap()), [asked_with]);
        }
        // Nobody listens there.
        for expires_at in [u32::MAX, 0] {
            let auth = signed_in("http://127.0.0.1:9".into(), expires_at);
            let signing_out = auth.logout().await;
            assert!(matches!(signing_out, Err(PortError::Unavailable(_))));
            assert!(!auth.status().unwrap().signed_in);
            assert!(auth.tokens().borrow().is_none());
        }
    });
}
