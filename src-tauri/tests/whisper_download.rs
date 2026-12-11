//! RF-40: a failed Whisper model download says why in the log (status, host, kind), and only a network error asks
//! the person to check the connection. A local fake stands in for Hugging Face.

use axum::Router;
use axum::http::StatusCode;
use axum::routing::get;
use nexus_lib::adapters::whisper::model::{WhisperModel, download_from};
use nexus_lib::ports::PortError;
use tauri::async_runtime::block_on;

#[test]
fn a_failed_download_logs_its_reason() {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let dir = std::env::temp_dir().join(format!("nexus-whisper-{}", uuid::Uuid::new_v4()));
    block_on(async {
        // The file is gone at the source: not the person's connection.
        let router = Router::new().fallback(get(|| async { StatusCode::NOT_FOUND }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let source = format!("http://{}/", listener.local_addr().unwrap());
        tauri::async_runtime::spawn(async move { axum::serve(listener, router).await });
        let error = download_from(&source, WhisperModel::LargeV3Turbo, &dir, |_| {})
            .await
            .unwrap_err();
        assert!(
            matches!(&error, PortError::Failed(reason) if reason == "HTTP 404 Not Found from 127.0.0.1"),
            "{error}"
        );

        // Nobody listening: a network error.
        let closed = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let source = format!("http://{}/", closed.local_addr().unwrap());
        drop(closed);
        let error = download_from(&source, WhisperModel::LargeV3Turbo, &dir, |_| {})
            .await
            .unwrap_err();
        assert!(
            matches!(&error, PortError::Unavailable(reason) if reason.starts_with("connect error with 127.0.0.1")),
            "{error}"
        );
    });
    assert!(!WhisperModel::LargeV3Turbo.path(&dir).exists());
    let _ = std::fs::remove_dir_all(dir);
}
