//! RF-30: starts the live captions of a recording, which also feed its live transcript (RF-44). Without a Deepgram key, or when Deepgram refuses or
//! can't be reached, the caption says why for as long as the recording lasts, instead of silently
//! showing nothing.

use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::mpsc::UnboundedReceiver;
use uuid::Uuid;

use super::copilot::{board::Speaker, run as copilot};
use super::detect::MeetingApp;
use super::live::{self, Caption, Trouble};
use super::recorder::Tap;
use super::runtime::{CAPTIONS_CHANGED, CaptionsState, lock, log_refresh};
use crate::adapters::deepgram::live::Said;
use crate::adapters::deepgram::{self, Deepgram};

/// The recorder's tap: the stream ends with the recording, and so does its caption.
pub fn start(app: &AppHandle, id: Uuid, meeting: MeetingApp) -> Option<Tap> {
    let deepgram = app.try_state::<Deepgram>()?;
    let ready = deepgram.key().ok().zip(deepgram.listen_url(true).ok());
    let (tap, mut audio) = live::tap();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        lock(&app.state::<CaptionsState>()).push(Caption::new(id, meeting));
        copilot::open(&app, id);
        log_refresh(&app);
        let heard = |said: Said<'_>| {
            change(&app, id, |caption| caption.heard(said.text, said.is_final));
            let speaker = if said.channel == 1 {
                Speaker::Me
            } else {
                Speaker::Others
            };
            copilot::heard(&app, id, speaker, said.text, said.is_final, said.start_ms);
        };
        let ended = match &ready {
            Some((key, listen)) => deepgram::live::stream(listen, key, &mut audio, heard).await,
            None => Err((Trouble::NoKey, "no Deepgram key".into())),
        };
        // The recording ended first: Deepgram dropping the socket after it is no failure (R4-18).
        if let Err((_, e)) = &ended
            && audio.is_closed()
        {
            log::debug!("live captions ended: {e}");
        } else if let Err((trouble, e)) = ended {
            log::warn!("live captions stopped: {e}");
            change(&app, id, |caption| caption.trouble = Some(trouble));
            until_the_end(&mut audio).await;
        }
        lock(&app.state::<CaptionsState>()).retain(|c| c.id != id);
        copilot::close(&app, id);
        log_refresh(&app);
    });
    Some(tap)
}

fn change(app: &AppHandle, id: Uuid, change: impl FnOnce(&mut Caption)) {
    let state = app.state::<CaptionsState>();
    let mut captions = lock(&state);
    if let Some(caption) = captions.iter_mut().find(|c| c.id == id) {
        change(caption);
    }
    let _ = app.emit(CAPTIONS_CHANGED, captions.clone());
}

/// The recording goes on after a failure: its audio is let through until it ends.
async fn until_the_end(audio: &mut UnboundedReceiver<Vec<i16>>) {
    while audio.recv().await.is_some() {}
}
