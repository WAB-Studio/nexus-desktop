//! The meeting detail's commands beyond renaming, labels and deleting (`meetings.rs`): archive, the
//! summaries and the action items.

use std::sync::Arc;

use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

use crate::commands::modules::Registry;
use crate::core::background::BackgroundJobs;
use crate::core::outbox::Outbox;
use crate::modules::meetings::renote::{self, NotePorts, Renoted};
use crate::modules::meetings::runtime::Root;
use crate::ports::meeting_store::MeetingStore;
use crate::ports::{PortError, Store};

/// MT's Archive / Unarchive: an archived meeting leaves the list until the list shows the archived ones.
#[tauri::command]
pub async fn archive_meeting(
    meetings: State<'_, Arc<dyn MeetingStore>>,
    id: Uuid,
    archived: bool,
) -> Result<(), PortError> {
    meetings.archive(id, archived)
}

/// MT's "Summaries": shows an earlier summary; its Nodex note follows.
#[tauri::command]
pub async fn show_meeting_summary(
    app: AppHandle,
    id: Uuid,
    run: Uuid,
) -> Result<Renoted, PortError> {
    app.state::<Arc<dyn MeetingStore>>().show_summary(id, run)?;
    replace_note(&app, id).await
}

/// The note as the meeting shows it now. Not during a test run: Nodex then points to its fake.
pub(crate) async fn replace_note(app: &AppHandle, id: Uuid) -> Result<Renoted, PortError> {
    let background = app.state::<BackgroundJobs>();
    let paused = background.gate().await;
    if *paused {
        return Err(PortError::Unavailable(
            "sync is paused for a test run".into(),
        ));
    }
    let sent = app.state::<Arc<dyn Store>>().history().await?;
    let store = app.state::<Arc<dyn MeetingStore>>();
    let outbox = app.state::<Arc<Outbox>>();
    let ports = NotePorts {
        store: store.inner().as_ref(),
        registry: app.state::<Registry>().inner(),
        outbox: outbox.as_ref(),
        sent: &sent,
    };
    renote::replace(&app.state::<Root>().0, id, &ports).await
}
