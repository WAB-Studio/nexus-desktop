//! RNF-14: the updater installs only a genuine, newer release from GitHub. A fake update server on 127.0.0.1
//! serves bad manifests and installers; the plugin runs with tauri.conf.json's own updater settings and a
//! throwaway test key (tests/fixtures/updater.json), never the release key.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::get;
use nexus_lib::updater::trusted;
use serde_json::{Value, json};
use tauri::Url;
use tauri::async_runtime::block_on;
use tauri::test::{MockRuntime, mock_builder, mock_context, noop_assets};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

const CONF: &str = include_str!("../../tauri.conf.json");
const FIXTURES: &str = include_str!("../fixtures/updater.json");
/// The manifest's platform key, so the test doesn't depend on the runner's OS and architecture.
const TARGET: &str = "test";

type Files = Arc<Mutex<HashMap<String, Vec<u8>>>>;

/// The fake GitHub: whatever was put at a path is served there.
struct Server {
    files: Files,
    base: Url,
}

impl Server {
    async fn start() -> Self {
        let files = Files::default();
        let router = Router::new()
            .route("/{file}", get(serve))
            .with_state(files.clone());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = Url::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap();
        tauri::async_runtime::spawn(async move { axum::serve(listener, router).await });
        Self { files, base }
    }

    fn put(&self, file: &str, body: impl Into<Vec<u8>>) -> Url {
        self.files.lock().unwrap().insert(file.into(), body.into());
        self.base.join(file).unwrap()
    }

    /// A `latest.json` announcing `version`, with `signature` for the installer at `installer`.
    fn manifest(&self, version: &str, installer: &Url, signature: &str) -> Url {
        let manifest = json!({
            "version": version,
            "notes": "",
            "pub_date": "2026-12-10T00:00:00Z",
            "platforms": { TARGET: { "url": installer, "signature": signature } }
        });
        self.put("latest.json", manifest.to_string())
    }
}

async fn serve(
    State(files): State<Files>,
    Path(file): Path<String>,
) -> Result<Vec<u8>, StatusCode> {
    files
        .lock()
        .unwrap()
        .get(&file)
        .cloned()
        .ok_or(StatusCode::NOT_FOUND)
}

fn fixture(name: &str) -> String {
    let fixtures: Value = serde_json::from_str(FIXTURES).unwrap();
    fixtures[name].as_str().unwrap().to_string()
}

/// Nexus at 0.1.0 with its own updater settings, the test key in place of the release key.
fn app() -> tauri::App<MockRuntime> {
    let conf: Value = serde_json::from_str(CONF).unwrap();
    let mut updater = conf["plugins"]["updater"].clone();
    updater["pubkey"] = fixture("pubkey").into();
    let mut context = mock_context(noop_assets());
    context
        .config_mut()
        .plugins
        .0
        .insert("updater".into(), updater);
    mock_builder()
        .plugin(tauri_plugin_updater::Builder::new().target(TARGET).build())
        .build(context)
        .unwrap()
}

async fn check(app: &tauri::App<MockRuntime>, manifest: Url) -> Result<Option<Update>, Error> {
    app.updater_builder()
        .endpoints(vec![manifest])?
        .build()?
        .check()
        .await
}

/// What downloading the announced release gives: the installer only if it verified.
async fn download(
    app: &tauri::App<MockRuntime>,
    server: &Server,
    version: &str,
    sig: &str,
    installer: &Url,
) -> Result<Vec<u8>, Error> {
    let update = check(app, server.manifest(version, installer, &fixture(sig)))
        .await?
        .expect("a newer version is an update");
    update.download(|_, _| {}, || {}).await
}

#[test]
fn only_a_genuine_newer_release_installs() {
    let app = app();
    block_on(async {
        let server = Server::start().await;
        let payload = fixture("payload");
        let installer = server.put("installer", payload.clone());

        // The control: a genuine release verifies.
        let got = download(&app, &server, "9.9.9", "signed_9_9_9", &installer).await;
        let got = got.unwrap();
        assert_eq!(got, payload.as_bytes());

        // It waits for Nexus to close, and is installed as its announcement said (`restart`).
        let manifest = server.manifest("9.9.9", &installer, &fixture("signed_9_9_9"));
        let found = check(&app, manifest).await.unwrap().unwrap();
        let updater = app.updater_builder().build().unwrap();
        let kept = updater.restore_update(found.raw_json).unwrap().unwrap();
        kept.verify(&got).unwrap();

        // A signature made with another key that claims the release key's id.
        let forged = download(&app, &server, "9.9.9", "other_key_9_9_9", &installer).await;
        assert!(matches!(forged, Err(Error::Minisign(_))), "{forged:?}");

        // The installer changed after it was signed.
        let tampered = server.put("tampered", format!("{payload}evil"));
        let changed = download(&app, &server, "9.9.9", "signed_9_9_9", &tampered).await;
        assert!(matches!(changed, Err(Error::Minisign(_))), "{changed:?}");

        // The signed comment (which carries the version) edited.
        let comment = download(&app, &server, "9.9.9", "comment_changed", &installer).await;
        assert!(matches!(comment, Err(Error::Minisign(_))), "{comment:?}");

        // A tampered latest.json relabels an old genuine release as new: a downgrade in disguise.
        let relabelled = download(&app, &server, "9.9.9", "signed_0_0_1", &installer).await;
        assert!(
            matches!(relabelled, Err(Error::SignedVersionMismatch { .. })),
            "{relabelled:?}"
        );

        // A signature that names no version can't be checked against the manifest: refused.
        let unversioned =
            download(&app, &server, "9.9.9", "signed_without_version", &installer).await;
        assert!(
            matches!(unversioned, Err(Error::MissingSignedVersion)),
            "{unversioned:?}"
        );

        // An older or the same version is no update, even genuinely signed.
        for old in ["0.0.1", "0.1.0", "v0.1.0"] {
            let manifest = server.manifest(old, &installer, &fixture("signed_0_0_1"));
            assert!(
                check(&app, manifest).await.unwrap().is_none(),
                "{old} offered"
            );
        }

        // A broken or truncated latest.json fails the check instead of offering anything.
        for body in [
            "not json",
            r#"{"version":"9.9.9"}"#,
            r#"{"version":"9.9.9","platforms":{}}"#,
        ] {
            let manifest = server.put("latest.json", body);
            assert!(check(&app, manifest).await.is_err(), "{body} accepted");
        }
    });
}

#[test]
fn the_installer_comes_only_from_github_over_https() {
    for url in [
        "https://github.com/WAB-Studio/nexus-desktop/releases/download/v1.0.0/Nexus_1.0.0_x64-setup.exe",
        "https://api.github.com/repos/WAB-Studio/nexus-desktop/releases/assets/1",
    ] {
        assert!(trusted(&Url::parse(url).unwrap()).is_ok(), "{url}");
    }
    for url in [
        "http://github.com/WAB-Studio/nexus-desktop/releases/download/v1.0.0/x.exe",
        "http://api.github.com/repos/WAB-Studio/nexus-desktop/releases/assets/1",
        "https://evil.example/Nexus_1.0.0_x64-setup.exe",
        "https://github.com.evil.example/x.exe",
        "https://user@evil.example/github.com/x.exe",
        "ftp://github.com/x.exe",
        "file:///C:/Windows/Temp/x.exe",
        "http://127.0.0.1:8080/x.exe",
    ] {
        assert!(trusted(&Url::parse(url).unwrap()).is_err(), "{url}");
    }
}

#[test]
fn the_update_settings_stay_https_github_and_signed() {
    let conf: Value = serde_json::from_str(CONF).unwrap();
    let updater = conf["plugins"]["updater"].as_object().unwrap();
    for endpoint in updater["endpoints"].as_array().unwrap() {
        let endpoint = endpoint.as_str().unwrap();
        assert!(
            endpoint.starts_with("https://github.com/WAB-Studio/nexus-desktop/releases/"),
            "{endpoint}"
        );
    }
    assert_eq!(updater["requireSignedVersion"], true);
    for key in updater.keys() {
        assert!(
            !key.starts_with("dangerous") && key != "allowDowngrades",
            "{key} is set"
        );
    }
    // The release key, not the test key.
    assert_ne!(updater["pubkey"].as_str().unwrap(), fixture("pubkey"));
}
