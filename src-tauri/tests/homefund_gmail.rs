//! RF-14: the receipts Gmail finds reach HomeFund's email webhook as the uploader sends them, signed with the
//! session, and a message is sent once. Against a fake Gmail and a fake HomeFund and Supabase Auth.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use axum::http::HeaderMap;
use axum::routing::post;
use axum::{Json, Router};
use nexus_lib::adapters::homefund_email::EmailWebhook;
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::modules::homefund::gmail::{self, Progress};
use nexus_lib::ports::mail::{Email, Mailbox};
use nexus_lib::ports::{PortError, SecretStore};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

#[derive(Default)]
struct FakeSecrets(Mutex<HashMap<String, String>>);

impl SecretStore for FakeSecrets {
    fn get(&self, key: &str) -> Result<Option<String>, PortError> {
        Ok(self.0.lock().unwrap().get(key).cloned())
    }
    fn set(&self, key: &str, value: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().insert(key.into(), value.into());
        Ok(())
    }
    fn delete(&self, key: &str) -> Result<(), PortError> {
        self.0.lock().unwrap().remove(key);
        Ok(())
    }
}

fn bold_receipt() -> Email {
    Email {
        subject: "Comprobante de pago Bold".into(),
        text: "Pagaste $52.300 en Panaderia La 14 con Bold.".into(),
        html: "<p>Pagaste <b>$52.300</b> en Panaderia La 14 con Bold.</p>".into(),
    }
}

/// Gmail with one Bold receipt in the search, whatever the date; remembers the searches.
#[derive(Default)]
struct FakeGmail {
    searches: Mutex<Vec<String>>,
}

#[async_trait]
impl Mailbox for FakeGmail {
    async fn search(&self, query: &str) -> Result<Vec<String>, PortError> {
        self.searches.lock().unwrap().push(query.into());
        Ok(vec!["18c0bold".into()])
    }

    async fn read(&self, id: &str) -> Result<Email, PortError> {
        assert_eq!(id, "18c0bold");
        Ok(bold_receipt())
    }
}

type Received = Arc<Mutex<Vec<(String, Value)>>>;

/// HomeFund's `/api/webhooks/email` (records the bearer and the body) and Supabase Auth's sign-in, on one port.
async fn serve(received: Received) -> String {
    let router = Router::new()
        .route(
            "/homefund/api/webhooks/email",
            post(
                move |headers: HeaderMap, Json(body): Json<Value>| async move {
                    let bearer = headers["authorization"].to_str().unwrap().to_string();
                    received.lock().unwrap().push((bearer, body));
                    Json(json!({ "deliveryId": "d1", "status": "pending", "duplicate": false }))
                },
            ),
        )
        .route(
            "/auth/v1/verify",
            post(|| async {
                Json(json!({
                    "access_token": "jwt-1",
                    "refresh_token": "refresh-1",
                    "expires_at": 4_000_000_000u64,
                    "user": { "email": "wilson@example.com" },
                }))
            }),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await });
    url
}

#[test]
fn receipt_reaches_the_inbox_once() {
    block_on(async {
        let received = Received::default();
        let base = serve(received.clone()).await;
        let config = SupabaseConfig {
            url: base.clone(),
            publishable_key: "sb_publishable_test".into(),
        };
        let auth = Arc::new(SupabaseAuth::new(config, Arc::new(FakeSecrets::default())));
        auth.login("wilson@example.com", "123456").await.unwrap();
        let inbox = EmailWebhook::new(&format!("{base}/homefund"), auth);
        let gmail = FakeGmail::default();
        let path = std::env::temp_dir().join(format!("nexus-gmail-{}.json", std::process::id()));

        let now = 1_765_300_000;
        let mut progress = Progress::new(now - 600);
        let sent = gmail::forward_new(&gmail, &inbox, &mut progress, now).await;
        assert_eq!(sent.unwrap(), 1);
        progress.save(&path).unwrap();

        assert_eq!(
            *received.lock().unwrap(),
            vec![(
                "Bearer jwt-1".to_string(),
                serde_json::to_value(bold_receipt()).unwrap()
            )]
        );
        assert_eq!(
            gmail.searches.lock().unwrap()[0],
            format!("{} after:{}", gmail::QUERY, now - 600)
        );
        assert!(gmail::QUERY.contains("bold.co"));

        // Next round, from what was saved: Gmail still lists the message (the overlap), nothing is resent.
        let mut progress = Progress::load(&path).unwrap();
        let sent = gmail::forward_new(&gmail, &inbox, &mut progress, now + 600).await;
        assert_eq!(sent.unwrap(), 0);
        assert_eq!(received.lock().unwrap().len(), 1);
        std::fs::remove_file(path).unwrap();
    });
}
