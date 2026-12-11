//! RF-14: the receipts Gmail finds reach HomeFund's email webhook as the uploader sends them, signed with the
//! session, and a message is sent once, also across accounts; one account failing doesn't stop the others. Against
//! fake Gmail accounts and a fake HomeFund and Supabase Auth.

mod common;

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use axum::http::HeaderMap;
use axum::routing::post;
use axum::{Json, Router};
use common::FakeSecrets;
use nexus_lib::adapters::homefund_email::EmailWebhook;
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::modules::homefund::gmail::{self, Progress};
use nexus_lib::ports::PortError;
use nexus_lib::ports::mail::{Email, Mailbox};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

fn bold_receipt() -> Email {
    Email {
        subject: "Comprobante de pago Bold".into(),
        text: "Pagaste $52.300 en Panaderia La 14 con Bold.".into(),
        html: "<p>Pagaste <b>$52.300</b> en Panaderia La 14 con Bold.</p>".into(),
        message_id: None,
    }
}

fn nequi_receipt() -> Email {
    Email {
        subject: "Pagaste con Nequi".into(),
        text: "Pagaste $18.000 en Tienda D1.".into(),
        html: String::new(),
        message_id: Some("<n-77@nequi.com.co>".into()),
    }
}

/// An account with its own messages (Gmail id, message), or one whose access was revoked.
struct Account {
    messages: Vec<(&'static str, Email)>,
    revoked: bool,
}

#[async_trait]
impl Mailbox for Account {
    async fn search(&self, _: &str) -> Result<Vec<String>, PortError> {
        if self.revoked {
            return Err(PortError::SignInRequired("google: 401".into()));
        }
        Ok(self.messages.iter().map(|(id, _)| id.to_string()).collect())
    }

    async fn read(&self, id: &str) -> Result<Email, PortError> {
        let (_, email) = self.messages.iter().find(|(i, _)| *i == id).unwrap();
        Ok(email.clone())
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

/// An inbox signed in to a fake HomeFund that records what it gets.
async fn inbox(received: Received) -> EmailWebhook {
    let base = serve(received).await;
    let config = SupabaseConfig {
        url: base.clone(),
        publishable_key: "sb_publishable_test".into(),
    };
    let auth = Arc::new(SupabaseAuth::new(config, Arc::new(FakeSecrets::default())));
    auth.login("wilson@example.com", "123456").await.unwrap();
    EmailWebhook::new(&format!("{base}/homefund"), auth)
}

#[test]
fn receipt_reaches_the_inbox_once() {
    block_on(async {
        let received = Received::default();
        let inbox = inbox(received.clone()).await;
        let gmail = FakeGmail::default();
        let mailboxes: [(&str, &dyn Mailbox); 1] = [("ana@example.com", &gmail)];
        let path = std::env::temp_dir().join(format!("nexus-gmail-{}.json", std::process::id()));

        let now = 1_765_300_000;
        let mut progress = Progress::default();
        let sent = gmail::forward_all(&mailboxes, &inbox, &mut progress, now).await;
        assert_eq!(sent.unwrap(), 1);
        progress.save(&path).unwrap();

        assert_eq!(
            *received.lock().unwrap(),
            vec![("Bearer jwt-1".to_string(), {
                // With no Message-ID, the Gmail message id, so HomeFund drops a message it already has (shelf S05).
                let mut body = serde_json::to_value(bold_receipt()).unwrap();
                body["external_ref"] = json!("18c0bold");
                body
            })]
        );
        // A new account starts now and never backfills.
        assert_eq!(
            gmail.searches.lock().unwrap()[0],
            format!("{} after:{now}", gmail::QUERY)
        );
        assert!(gmail::QUERY.contains("bold.co"));

        // Next round, from what was saved: Gmail still lists the message (the overlap), nothing is resent.
        let mut progress = Progress::load(&path, Some("ana@example.com")).unwrap();
        let sent = gmail::forward_all(&mailboxes, &inbox, &mut progress, now + 600).await;
        assert_eq!(sent.unwrap(), 0);
        assert_eq!(received.lock().unwrap().len(), 1);
        assert_eq!(
            progress.mark("ana@example.com").unwrap().read_at,
            Some(now + 600)
        );
        std::fs::remove_file(path).unwrap();
    });
}

#[test]
fn every_account_is_read_and_a_shared_receipt_is_sent_once() {
    block_on(async {
        let received = Received::default();
        let inbox = inbox(received.clone()).await;
        let revoked = Account {
            messages: Vec::new(),
            revoked: true,
        };
        let mine = Account {
            messages: vec![("m1", nequi_receipt()), ("m2", bold_receipt())],
            revoked: false,
        };
        // The same Nequi receipt, forwarded to the family account: another Gmail id, the same Message-ID.
        let family = Account {
            messages: vec![("f9", nequi_receipt())],
            revoked: false,
        };
        let mailboxes: [(&str, &dyn Mailbox); 3] = [
            ("old@example.com", &revoked),
            ("ana@example.com", &mine),
            ("family@example.com", &family),
        ];
        let now = 1_765_300_000;
        let mut progress = Progress::default();

        let result = gmail::forward_all(&mailboxes, &inbox, &mut progress, now).await;

        // The revoked account goes first and still doesn't stop the others; the round reports it.
        assert!(matches!(result, Err(PortError::SignInRequired(_))));
        let refs: Vec<Value> = received
            .lock()
            .unwrap()
            .iter()
            .map(|(_, body)| body["external_ref"].clone())
            .collect();
        assert_eq!(refs, [json!("<n-77@nequi.com.co>"), json!("m2")]);
        let old = progress.mark("old@example.com").unwrap();
        assert_eq!(old.error.as_deref(), Some("sign_in_required"));
        assert_eq!(old.read_at, None);
        for address in ["ana@example.com", "family@example.com"] {
            let mark = progress.mark(address).unwrap();
            assert_eq!((mark.read_at, mark.error.as_deref()), (Some(now), None));
        }
    });
}
