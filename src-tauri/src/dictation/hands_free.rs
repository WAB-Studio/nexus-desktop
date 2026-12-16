//! When a hands-free dictation is over (RF-56, RF-74): once Deepgram heard words, at the first of its end of the
//! phrase (`speech_final`, 300 ms of silence), a pause in loudness after them (`endpoint`, which also hears a pause
//! that noise hides from Deepgram), or `UtteranceEnd` (1 s with no new word) as the last resort. While Deepgram
//! connects, or once it failed, the loudness alone ends it. Either way at most 30 s, and 5 s without a word cancels
//! it and closes the bar: Deepgram's own "speech started" is set off by a fan or music, so only words count.

use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::thread;
use std::time::{Duration, Instant};

use tauri::AppHandle;

use super::endpoint::Endpoint;

const MAX: Duration = Duration::from_secs(30);
const NO_SPEECH: Duration = Duration::from_secs(5);
/// Deepgram not connected by then: the loudness ends this dictation, whatever Deepgram does later.
const CONNECT_LIMIT: Duration = Duration::from_secs(2);
const TICK: Duration = Duration::from_millis(50);

pub enum Signal {
    /// Deepgram's stream opened.
    Opened,
    /// Deepgram heard speech start.
    Speech,
    /// Deepgram gave words (interim or final).
    Words,
    /// Deepgram's end of the phrase, after words, and which signal it was.
    End(&'static str),
    /// Deepgram failed for this dictation.
    Failed,
    /// The loudness changed: speech heard, and a pause after it.
    Loud { speech: bool, paused: bool },
}

#[derive(Clone, Copy)]
enum Mode {
    Connecting,
    /// Opened this long after the start: its 5 s with no speech count from there, as the audio waited for it.
    Deepgram(Duration),
    Local,
}

/// The microphone's tap for the loudness: sends `Loud` when it changes.
pub fn loudness(signals: Sender<Signal>) -> impl FnMut(&[i16]) + Send {
    let mut endpoint = Endpoint::default();
    let mut last = (false, false);
    move |read: &[i16]| {
        endpoint.push(read);
        let now = (endpoint.heard_speech(), endpoint.paused());
        if now != last {
            last = now;
            let _ = signals.send(Signal::Loud {
                speech: now.0,
                paused: now.1,
            });
        }
    }
}

/// Watches dictation `id` until it is over, then hands it on (`keep`) or cancels it. `cloud`: Deepgram is
/// connecting. All senders gone means the microphone stopped: what it has is handed on.
pub fn watch(app: AppHandle, id: u64, signals: Receiver<Signal>, cloud: bool) {
    thread::spawn(move || {
        let started = Instant::now();
        let mut mode = if cloud { Mode::Connecting } else { Mode::Local };
        let (mut heard, mut end) = (false, None);
        let mut loud = (false, false);
        let mut last_words: Option<Instant> = None;
        let (keep, why) = loop {
            let elapsed = started.elapsed();
            if matches!(mode, Mode::Connecting) && elapsed >= CONNECT_LIMIT {
                log::info!(
                    "dictation: Deepgram not connected yet, the pause is judged by loudness"
                );
                mode = Mode::Local;
            }
            let (speech, over, since) = match mode {
                Mode::Connecting => (true, None, elapsed),
                Mode::Deepgram(opened) => {
                    let paused = (last_words.is_some() && loud.1).then_some("loudness pause");
                    (heard, end.or(paused), elapsed.saturating_sub(opened))
                }
                Mode::Local => (loud.0, loud.1.then_some("loudness pause"), elapsed),
            };
            // A "Hey Nexus" Whisper hasn't confirmed yet: its bar is hidden, so its text waits.
            if let Some(why) = over.filter(|_| !crate::wake::confirming(&app)) {
                break (true, why);
            }
            if elapsed >= MAX {
                break (true, "time limit");
            }
            if !speech && since >= NO_SPEECH {
                break (false, "no speech");
            }
            match signals.recv_timeout(TICK) {
                Ok(Signal::Opened) if matches!(mode, Mode::Connecting) => {
                    mode = Mode::Deepgram(started.elapsed())
                }
                // Not speech yet: noise sets it off, and it kept a false "Hey Nexus" listening for 22 s.
                Ok(Signal::Speech) => {}
                Ok(Signal::Words) => {
                    heard = true;
                    last_words = Some(Instant::now());
                }
                Ok(Signal::End(signal)) => end = Some(signal),
                Ok(Signal::Failed) if !matches!(mode, Mode::Local) => {
                    log::info!("dictation: Deepgram failed, the pause is judged by loudness");
                    mode = Mode::Local;
                }
                Ok(Signal::Loud { speech, paused }) => loud = (speech, paused),
                Ok(_) | Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break (true, "the microphone stopped"),
            }
        };
        let since_words = last_words
            .map(|at| format!(", {} ms after the last words", at.elapsed().as_millis()))
            .unwrap_or_default();
        log::info!(
            "dictation: hands-free end ({why}) after {} ms{since_words}",
            started.elapsed().as_millis()
        );
        super::end(&app, id, keep);
        // Only "Hey Nexus" starts a hands-free dictation: nobody spoke, so the bar goes too.
        if why == "no speech" {
            crate::bar::hide(&app);
        }
    });
}
