//! RF-34: studyAid's news come from one connection that tries again by itself. Nothing is told twice, and the page learns
//! when the server is there and why it isn't.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::get;
use futures_util::{StreamExt, stream};
use nexus_lib::modules::studyaid::news::{Heard, Link, News};
use tauri::async_runtime::block_on;
use tokio::sync::watch;

use crate::studyaid_backend::{events, studyaid};

const DOWN: Link = Link::Down { code: None };

#[test]
fn the_news_go_on_after_a_cut_and_none_is_told_twice() {
    block_on(async {
        let tries = Arc::new(AtomicUsize::new(0));
        let counted = tries.clone();
        let news = get(async move || {
            let said = |n: usize| {
                Ok::<_, std::io::Error>(format!(
                    "event: ping\ndata: {{}}\n\nevent: generation_updated\ndata: {{\"id\":{n}}}\n\n"
                ))
            };
            match counted.fetch_add(1, Ordering::SeqCst) {
                // It restarts after two; then the way to it answers for it; then it is back.
                0 => events(Body::from_stream(stream::iter([said(1), said(2)]))),
                1 => StatusCode::BAD_GATEWAY.into_response(),
                _ => events(Body::from_stream(
                    stream::iter([said(3)]).chain(stream::pending()),
                )),
            }
        });
        let (backend, _) = studyaid(Router::new().route("/api/notifications", news)).await;
        let news = Arc::new(News::default());
        let (server, watched) = watch::channel(None);
        let heard = Arc::new(Mutex::new(Vec::new()));
        let task = tokio::spawn({
            let (news, heard) = (news.clone(), heard.clone());
            async move {
                let on = |one| heard.lock().unwrap().push(one);
                news.listen(&backend, watched, on).await
            }
        });
        let wait = async |what: usize| {
            for _ in 0..500 {
                if heard.lock().unwrap().len() >= what {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            heard.lock().unwrap().split_off(0)
        };
        let told = |all: &[Heard]| -> Vec<String> {
            let one = |heard: &Heard| match heard {
                Heard::Link(link) => serde_json::to_string(link).unwrap(),
                Heard::News(news) => news.data["id"].to_string(),
            };
            all.iter().map(one).collect()
        };
        let restarting = r#"{"state":"down","code":"restarting"}"#;

        // Signed out, or the module off: not one try.
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert_eq!((tries.load(Ordering::SeqCst), news.link()), (0, DOWN));

        server.send_replace(Some("a".into()));
        let first = wait(4).await;
        assert_eq!(told(&first), [r#"{"state":"up"}"#, "1", "2", restarting]);
        // Asked to try now, it answers how it went: still down, then up, each without waiting for its own next try.
        let still = news.reconnect().await;
        assert_eq!(serde_json::to_string(&still).unwrap(), restarting);
        assert_eq!(news.reconnect().await, Link::Up);
        assert_eq!(told(&wait(2).await), [r#"{"state":"up"}"#, "3"]);
        assert_eq!(tries.load(Ordering::SeqCst), 3);

        server.send_replace(None);
        assert_eq!(told(&wait(1).await), [r#"{"state":"down"}"#]);
        task.abort();
    });
}
