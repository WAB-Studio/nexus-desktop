//! The backups' Drive (RF-66): Drive REST v3 with the `drive.file` scope, so Nexus sees only the files it made. Its
//! refresh token is its own `SecretStore` entry, apart from Gmail's; the access token only in memory.

use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use reqwest::{Client, RequestBuilder, Response, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::Mutex;
use url::Url;

use super::oauth::{self, DRIVE_SCOPE, TIMEOUT};
use super::{EXPIRY_MARGIN, INDEX_KEY, failed};
use crate::ports::backup::{BackupDrive, DriveFile};
use crate::ports::{PortError, SecretStore};

const KEY: &str = "google.drive";
const API: &str = "https://www.googleapis.com/drive/v3";
const UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER: &str = "application/vnd.google-apps.folder";
const FILE_FIELDS: &str = "id,name,size,createdTime";
/// An upload or download of a whole copy (or a long meeting's audio) on a slow line.
const TRANSFER: Duration = Duration::from_secs(30 * 60);

#[derive(Serialize, Deserialize)]
struct Account {
    address: String,
    refresh_token: String,
}

pub struct Drive {
    secrets: Arc<dyn SecretStore>,
    http: Client,
    access: Mutex<Option<(String, Instant)>>,
}

impl Drive {
    pub fn new(secrets: Arc<dyn SecretStore>) -> Self {
        Self {
            secrets,
            http: Client::new(),
            access: Mutex::new(None),
        }
    }

    fn saved(&self) -> Result<Option<Account>, PortError> {
        self.secrets
            .get(KEY)?
            .map(|json| serde_json::from_str(&json).map_err(failed))
            .transpose()
    }

    async fn token(&self) -> Result<String, PortError> {
        let mut access = self.access.lock().await;
        if let Some((token, until)) = access.as_ref()
            && Instant::now() < *until
        {
            return Ok(token.clone());
        }
        let account = self
            .saved()?
            .ok_or_else(|| PortError::SignInRequired("google drive not connected".into()))?;
        let tokens = oauth::refresh(&self.http, &account.refresh_token).await?;
        let until = Instant::now() + Duration::from_secs(tokens.expires_in) - EXPIRY_MARGIN;
        *access = Some((tokens.access_token.clone(), until));
        Ok(tokens.access_token)
    }

    /// One authorized call; an access token Google refused is dropped so the next one asks for a new one.
    async fn call(
        &self,
        build: impl FnOnce(&Client) -> RequestBuilder,
    ) -> Result<Value, PortError> {
        let token = self.token().await?;
        let result = json(send(build(&self.http).bearer_auth(token)).await).await;
        if let Err(PortError::SignInRequired(_)) = result {
            *self.access.lock().await = None;
        }
        result
    }
}

#[async_trait]
impl BackupDrive for Drive {
    async fn connect(
        &self,
        open: &(dyn for<'u> Fn(&'u str) + Send + Sync),
    ) -> Result<String, PortError> {
        // The Gmail account already connected is the likely one.
        let gmail: Option<Vec<String>> = self
            .secrets
            .get(INDEX_KEY)?
            .and_then(|json| serde_json::from_str(&json).ok());
        let hint = gmail.and_then(|accounts| accounts.into_iter().next());
        let request = oauth::Request {
            scope: DRIVE_SCOPE,
            login_hint: hint.as_deref(),
            page: "backup.connectedPage",
        };
        let tokens = oauth::authorize(&self.http, request, open).await?;
        let refresh_token = tokens
            .refresh_token
            .ok_or_else(|| PortError::Failed("google returned no refresh token".into()))?;
        let about = send(
            self.http
                .get(url(
                    &format!("{API}/about"),
                    &[("fields", "user(emailAddress)")],
                )?)
                .bearer_auth(&tokens.access_token)
                .timeout(TIMEOUT),
        );
        let address = json(about.await).await?["user"]["emailAddress"]
            .as_str()
            .ok_or_else(|| PortError::Failed("drive: no address".into()))?
            .trim()
            .to_lowercase();
        let account = Account {
            address: address.clone(),
            refresh_token,
        };
        self.secrets
            .set(KEY, &serde_json::to_string(&account).map_err(failed)?)?;
        let until = Instant::now() + Duration::from_secs(tokens.expires_in) - EXPIRY_MARGIN;
        *self.access.lock().await = Some((tokens.access_token, until));
        Ok(address)
    }

    fn account(&self) -> Result<Option<String>, PortError> {
        Ok(self.saved()?.map(|a| a.address))
    }

    async fn disconnect(&self) -> Result<(), PortError> {
        *self.access.lock().await = None;
        self.secrets.delete(KEY)
    }

    async fn folder(&self, name: &str, parent: Option<&str>) -> Result<String, PortError> {
        let parent = parent.unwrap_or("root");
        let query = format!(
            "name = '{}' and mimeType = '{FOLDER}' and '{}' in parents and trashed = false",
            quote(name),
            quote(parent)
        );
        let search = url(
            &format!("{API}/files"),
            &[("q", query.as_str()), ("fields", "files(id)")],
        )?;
        let found = self.call(|http| http.get(search).timeout(TIMEOUT)).await?;
        if let Some(id) = found["files"][0]["id"].as_str() {
            return Ok(id.to_string());
        }
        let body = json!({ "name": name, "mimeType": FOLDER, "parents": [parent] });
        let create = url(&format!("{API}/files"), &[("fields", "id")])?;
        let made = self
            .call(|http| http.post(create).json(&body).timeout(TIMEOUT))
            .await?;
        made["id"]
            .as_str()
            .map(str::to_string)
            .ok_or_else(|| PortError::Failed("drive: folder without id".into()))
    }

    async fn list(&self, folder: &str) -> Result<Vec<DriveFile>, PortError> {
        let query = format!("'{}' in parents and trashed = false", quote(folder));
        let fields = format!("nextPageToken,files({FILE_FIELDS})");
        let mut files = Vec::new();
        let mut page = String::new();
        loop {
            let mut params = vec![
                ("q", query.as_str()),
                ("fields", fields.as_str()),
                ("pageSize", "1000"),
            ];
            if !page.is_empty() {
                params.push(("pageToken", &page));
            }
            let page_url = url(&format!("{API}/files"), &params)?;
            let result = self
                .call(|http| http.get(page_url).timeout(TIMEOUT))
                .await?;
            files.extend(
                result["files"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(file_of),
            );
            match result["nextPageToken"].as_str() {
                Some(next) => page = next.to_string(),
                None => return Ok(files),
            }
        }
    }

    /// Google's resumable upload: a session first, then the bytes streamed from the file.
    async fn upload(&self, folder: &str, name: &str, path: &Path) -> Result<DriveFile, PortError> {
        let length = tokio::fs::metadata(path).await.map_err(failed)?.len();
        let token = self.token().await?;
        let metadata = json!({ "name": name, "parents": [folder] });
        let session = send(
            self.http
                .post(url(
                    UPLOAD,
                    &[("uploadType", "resumable"), ("fields", FILE_FIELDS)],
                )?)
                .bearer_auth(&token)
                .header("X-Upload-Content-Type", "application/octet-stream")
                .header("X-Upload-Content-Length", length.to_string())
                .json(&metadata)
                .timeout(TIMEOUT),
        )
        .await?;
        let location = session
            .headers()
            .get("location")
            .and_then(|l| l.to_str().ok())
            .ok_or_else(|| PortError::Failed("drive: no upload session".into()))?
            .to_string();
        let file = tokio::fs::File::open(path).await.map_err(failed)?;
        let sent = send(
            self.http
                .put(location)
                .header("content-length", length.to_string())
                .body(file)
                .timeout(TRANSFER),
        );
        Ok(file_of(&json(sent.await).await?))
    }

    async fn download(&self, id: &str) -> Result<Vec<u8>, PortError> {
        let token = self.token().await?;
        let response = send(
            self.http
                .get(url(
                    &format!("{API}/files/{}", url_part(id)),
                    &[("alt", "media")],
                )?)
                .bearer_auth(token)
                .timeout(TRANSFER),
        )
        .await?;
        let bytes = response.bytes().await.map_err(unavailable)?;
        Ok(bytes.to_vec())
    }

    async fn delete(&self, id: &str) -> Result<(), PortError> {
        let result = self
            .call(|http| {
                http.delete(format!("{API}/files/{}", url_part(id)))
                    .timeout(TIMEOUT)
            })
            .await;
        match result {
            Err(PortError::Failed(detail)) if detail.contains("404") => Ok(()),
            other => other.map(|_| ()),
        }
    }
}

/// The response if its status is a success; otherwise why, as the Gmail reader tells it, plus a full Drive.
async fn send(request: RequestBuilder) -> Result<Response, PortError> {
    let response = request.send().await.map_err(unavailable)?;
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let body: Value = response.json().await.unwrap_or(Value::Null);
    let reason = body["error"]["errors"][0]["reason"].as_str().unwrap_or("");
    Err(match status {
        StatusCode::FORBIDDEN if reason == "storageQuotaExceeded" => PortError::Refused {
            code: "drive_full",
            detail: format!("drive: {status}"),
        },
        StatusCode::UNAUTHORIZED => PortError::SignInRequired(format!("drive: {status}")),
        StatusCode::BAD_REQUEST if body["error"].as_str() == Some("invalid_grant") => {
            PortError::SignInRequired(format!("drive: {status}"))
        }
        StatusCode::TOO_MANY_REQUESTS => PortError::Unavailable(format!("drive: {status}")),
        StatusCode::FORBIDDEN if reason.contains("ateLimitExceeded") => {
            PortError::Unavailable(format!("drive: {status}"))
        }
        _ if status.is_server_error() => PortError::Unavailable(format!("drive: {status}")),
        // Google's reason (e.g. accessNotConfigured when the Drive API is off) says what to fix; it never holds data.
        _ => PortError::Failed(format!("drive: {status} {reason}")),
    })
}

/// A success's JSON body; an empty one (a delete) is `null`.
async fn json(response: Result<Response, PortError>) -> Result<Value, PortError> {
    let bytes = response?.bytes().await.map_err(unavailable)?;
    if bytes.is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_slice(&bytes)
        .map_err(|e| PortError::Unavailable(format!("drive: unreadable answer: {e}")))
}

fn file_of(value: &Value) -> DriveFile {
    let text = |key: &str| value[key].as_str().unwrap_or_default().to_string();
    DriveFile {
        id: text("id"),
        name: text("name"),
        // Drive sends int64 as a string; a folder has none.
        size: value["size"]
            .as_str()
            .and_then(|s| s.parse().ok())
            .unwrap_or(0),
        created: text("createdTime"),
    }
}

/// A value inside a Drive query's single quotes.
fn quote(value: &str) -> String {
    value.replace('\\', "\\\\").replace('\'', "\\'")
}

/// Drive ids are URL-safe already; anything else is refused rather than sent into the path.
fn url_part(id: &str) -> String {
    id.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect()
}

fn url(base: &str, params: &[(&str, &str)]) -> Result<Url, PortError> {
    Url::parse_with_params(base, params).map_err(failed)
}

fn unavailable(e: reqwest::Error) -> PortError {
    PortError::Unavailable(format!("drive: {e}"))
}
