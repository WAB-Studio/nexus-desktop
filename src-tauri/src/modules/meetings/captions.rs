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
use super::runtime::{CAPTIONS_CHANGED, CaptionsState, MeetingsState, lock, log_refresh};
use super::service::start::LANGUAGES;
use crate::adapters::deepgram::live::{Event, meeting_query};
use crate::adapters::deepgram::{self, Deepgram};

/// The recorder's tap: the stream ends with the recording, and so does its caption. A failure (no key yet, Deepgram
/// down, a dropped socket) doesn't end the caption: it says why and tries again while the recording lasts, reading the
/// key afresh each time, so a key added mid-meeting starts the captions. The recording itself never depends on them.
pub fn start(app: &AppHandle, id: Uuid, meeting: MeetingApp) -> Option<Tap> {
    app.try_state::<Deepgram>()?;
    let (tap, mut audio) = live::tap();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        lock(&app.state::<CaptionsState>()).push(Caption::new(id, meeting));
        copilot::open(&app, id);
        log_refresh(&app);
        let mut tries = 0usize;
        loop {
            let deepgram = app.state::<Deepgram>();
            let ready = deepgram.key().ok().zip(deepgram.listen_url(true).ok());
            // As the recording's final transcription: the Meetings language, read afresh.
            let language = lock(&app.state::<MeetingsState>())
                .language
                .clone()
                .filter(|l| LANGUAGES.contains(&l.as_str()));
            let heard = |event: Event| {
                let Event::Said(said) = event else { return };
                // Only the others' voices are told apart: the microphone is me.
                let (speaker, voice) = match said.channel {
                    1 => (Speaker::Me, None),
                    _ => (Speaker::Others, said.voice),
                };
                change(&app, id, |caption| {
                    caption.trouble = None;
                    caption.heard(
                        said.channel,
                        voice,
                        &said.text,
                        said.is_final,
                        said.start_ms,
                        said.end_ms,
                    )
                });
                copilot::heard(
                    &app,
                    id,
                    speaker,
                    voice,
                    &said.text,
                    said.is_final,
                    said.start_ms,
                    said.end_ms,
                );
            };
            let ended = match &ready {
                Some((key, listen)) => {
                    let query = meeting_query(language.as_deref());
                    deepgram::live::stream(listen, key, &query, &mut audio, heard).await
                }
                None => Err((Trouble::NoKey, "no Deepgram key".into())),
            };
            // The recording ended: Deepgram dropping the socket after it is no failure (R4-18).
            if audio.is_closed() {
                if let Err((_, e)) = &ended {
                    log::debug!("live captions ended: {e}");
                }
                break;
            }
            let Err((trouble, e)) = ended else { break };
            if tries == 0 || trouble != Trouble::NoKey {
                log::warn!("live captions stopped, trying again: {e}");
            }
            change(&app, id, |caption| caption.trouble = Some(trouble));
            if !wait(&mut audio, RETRY[tries.min(RETRY.len() - 1)]).await {
                break;
            }
            tries += 1;
        }
        lock(&app.state::<CaptionsState>()).retain(|c| c.id != id);
        copilot::close(&app, id);
        log_refresh(&app);
    });
    Some(tap)
}

/// Seconds between tries after a failure: quick at first, then every 30 s for as long as the recording lasts.
const RETRY: [u64; 4] = [2, 5, 10, 30];

/// Lets the recording's audio through for `secs`; false when the recording ended meanwhile.
async fn wait(audio: &mut UnboundedReceiver<Vec<i16>>, secs: u64) -> bool {
    let drain = async { while audio.recv().await.is_some() {} };
    tokio::time::timeout(std::time::Duration::from_secs(secs), drain)
        .await
        .is_err()
}

fn change(app: &AppHandle, id: Uuid, change: impl FnOnce(&mut Caption)) {
    let state = app.state::<CaptionsState>();
    let mut captions = lock(&state);
    if let Some(caption) = captions.iter_mut().find(|c| c.id == id) {
        change(caption);
    }
    // An emit fails only while the app closes: nothing is left to tell.
    let _ = app.emit(CAPTIONS_CHANGED, captions.clone());
}
