//! The bar's dictation through Deepgram's live streaming (RF-06, RF-56): the stream opens the moment the dictation
//! starts and the microphone's audio waits in memory until it connects, so no word is lost. Interim words show as
//! they come; final ones are committed. The log keeps timings only, never the words.

use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};
use tokio::sync::mpsc::{UnboundedSender, unbounded_channel};

use super::hands_free::Signal;
use crate::adapters::deepgram::Deepgram;
use crate::adapters::deepgram::live::{self, DICTATION_QUERY, Event};

/// Once the recording ends, Deepgram has this long to send its last words before the local model takes over.
const FLUSH_LIMIT: Duration = Duration::from_secs(5);

/// Gets the whole text heard so far after each result.
pub type OnText = Box<dyn Fn(String) + Send + Sync>;

#[derive(Default)]
struct Heard {
    finals: Vec<String>,
    interim: String,
}

impl Heard {
    fn text(&self) -> String {
        let mut words = self.finals.join(" ");
        if !self.interim.is_empty() {
            words.push(' ');
            words.push_str(&self.interim);
        }
        words.trim().to_string()
    }
}

pub struct Cloud {
    heard: Arc<Mutex<Heard>>,
    done: Receiver<Result<(), String>>,
}

impl Cloud {
    /// Opens the stream; the microphone's reads go to the returned sender. `None` when Deepgram has no key (or can't
    /// be addressed), with why in the log: the local model dictates instead. `signals`: a hands-free dictation's.
    pub fn open(
        app: &AppHandle,
        on_text: OnText,
        signals: Option<Sender<Signal>>,
    ) -> Option<(Self, UnboundedSender<Vec<i16>>)> {
        let deepgram = app.try_state::<Deepgram>()?;
        let ready = deepgram
            .key()
            .and_then(|key| Ok((key, deepgram.listen_url(true)?)));
        let (key, listen) = match ready {
            Ok(ready) => ready,
            Err(e) => {
                log::info!("dictation: local Whisper, Deepgram isn't ready: {e}");
                return None;
            }
        };
        let (audio_in, mut audio) = unbounded_channel();
        let (finished, done) = channel();
        let heard = Arc::new(Mutex::new(Heard::default()));
        let shared = heard.clone();
        tauri::async_runtime::spawn(async move {
            let started = Instant::now();
            let signal = |signal: Signal| {
                if let Some(signals) = &signals {
                    let _ = signals.send(signal);
                }
            };
            let mut spoke = false;
            let mut worded = false;
            let ended = live::stream(
                &listen,
                &key,
                DICTATION_QUERY,
                &mut audio,
                |event| match event {
                    Event::Opened => {
                        log::info!(
                            "dictation: Deepgram connected in {} ms",
                            started.elapsed().as_millis()
                        );
                        signal(Signal::Opened);
                    }
                    Event::SpeechStarted if !spoke => {
                        spoke = true;
                        signal(Signal::Speech);
                    }
                    Event::SpeechStarted => {}
                    Event::Said(said) => {
                        let words = !said.text.trim().is_empty();
                        if words && !worded {
                            worded = true;
                            log::info!(
                                "dictation: first words from Deepgram {} ms after the start",
                                started.elapsed().as_millis()
                            );
                        }
                        if words && !spoke {
                            spoke = true;
                            signal(Signal::Speech);
                        }
                        let text = {
                            let mut heard = shared.lock().unwrap();
                            match said.is_final {
                                true => {
                                    if words {
                                        heard.finals.push(said.text);
                                    }
                                    heard.interim.clear();
                                }
                                false => heard.interim = said.text,
                            }
                            heard.text()
                        };
                        on_text(text);
                        if said.speech_final && worded {
                            signal(Signal::End("speech_final"));
                        }
                    }
                    Event::UtteranceEnd if worded => signal(Signal::End("utterance_end")),
                    Event::UtteranceEnd => {}
                },
            )
            .await;
            let ended = ended.map_err(|(_, e)| e);
            if ended.is_err() {
                signal(Signal::Failed);
            }
            let _ = finished.send(ended);
        });
        Some((Self { heard, done }, audio_in))
    }

    /// The final text, once the recording ended (its audio sender dropped): Deepgram sends what it still holds and
    /// closes. On failure, why, and the words heard so far.
    pub fn finish(self) -> Result<String, (String, String)> {
        let failed = |why: String| (why, self.heard.lock().unwrap().text());
        match self.done.recv_timeout(FLUSH_LIMIT) {
            Ok(Ok(())) => Ok(self.heard.lock().unwrap().text()),
            Ok(Err(e)) => Err(failed(e)),
            Err(RecvTimeoutError::Timeout) => Err(failed(format!(
                "Deepgram didn't close {} s after the recording",
                FLUSH_LIMIT.as_secs()
            ))),
            Err(RecvTimeoutError::Disconnected) => Err(failed("the stream stopped".into())),
        }
    }
}
