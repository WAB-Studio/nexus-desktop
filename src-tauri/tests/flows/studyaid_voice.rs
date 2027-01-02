//! RF-35: what the student says and hears on this PC: the microphone's samples, what was said until the server has it, and
//! the voices. The tests with real models are opt-in; what they need is in each one's comment.

use std::path::{Path, PathBuf};
use std::sync::{Arc, mpsc};
use std::thread;
use std::time::{Duration, Instant};

use nexus_lib::adapters::piper::Piper;
use nexus_lib::adapters::piper::voices::Voice as PiperVoice;
use nexus_lib::adapters::qwen::{Qwen, pack};
use nexus_lib::adapters::speaking::{Clip, PiperTurn, QwenTurn, sound};
use nexus_lib::adapters::whisper::WhisperStt;
use nexus_lib::modules::studyaid::microphone::{Microphone, Open};
use nexus_lib::modules::studyaid::voice::Voice;
use nexus_lib::ports::PortError;
use nexus_lib::ports::audio::{AudioCapture, AudioSource, AudioStream};
use nexus_lib::ports::speech::{Heard, Hearing, Listener, Speech, Word};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use tokio::sync::watch;

use crate::common::temp_store;

/// A microphone, or why there is none.
struct Mic(Option<&'static str>);

struct Hum;

impl AudioStream for Hum {
    fn sample_rate(&self) -> u32 {
        16_000
    }
    fn read(&mut self) -> Result<Vec<i16>, PortError> {
        thread::sleep(Duration::from_millis(1));
        Ok(vec![3_277; 1_600])
    }
}

impl AudioCapture for Mic {
    fn open(&self, _: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        match self.0 {
            None => Ok(Box::new(Hum)),
            Some(why) => Err(PortError::Failed(why.into())),
        }
    }
}

/// Hears the same whatever is said.
struct Ear;

impl Listener for Ear {
    fn hearing(&self) -> Option<Hearing> {
        Some(Hearing {
            model: "small",
            card: false,
        })
    }
    fn prepare(&self) -> Result<(), PortError> {
        Ok(())
    }
    fn words(
        &self,
        samples: &[f32],
        language: &str,
        prompt: Option<&str>,
    ) -> Result<Heard, PortError> {
        assert_eq!((language, prompt), ("en-US", Some("She don't like it.")));
        Ok(Heard {
            model: "small",
            words: [("I", 0.75), (" goed", 0.5)]
                .map(|(word, probability)| Word {
                    word: word.into(),
                    probability,
                })
                .into(),
            pauses: 1,
            speech: Some(Speech {
                from: 0.0,
                to: samples.len() as f64 / 16_000.0,
            }),
        })
    }
}

/// This PC with that ear and no voice, its files in `dir`.
pub fn voice(dir: &Path) -> Arc<Voice> {
    let piper = Piper::new(dir.join("onnxruntime.dll"), dir.join("voices"));
    let qwen = Qwen::new(dir.join("qwen"), dir.into());
    let microphone = Microphone::new(Arc::new(Mic(None)));
    Arc::new(Voice::new(Arc::new(Ear), microphone, piper, qwen))
}

#[test]
fn the_microphone_gives_what_it_hears_then_its_end_and_is_one() {
    let microphone = Microphone::new(Arc::new(Mic(None)));
    let page = Open::new(microphone.clone());
    let (told, samples) = mpsc::channel();
    let take = move |read| {
        let _ = told.send(read);
    };
    page.open(Box::new(take)).unwrap();
    // One at a time: the bar can't dictate, and "Hey Nexus" pauses.
    assert!(microphone.taken());
    let again = page.open(Box::new(|_| {})).unwrap_err();
    assert_eq!(
        serde_json::to_value(again).unwrap(),
        json!({ "code": "microphone_in_use" })
    );
    page.close();
    let all: Vec<Vec<u8>> = samples.iter().collect();
    let (end, said) = all.split_last().unwrap();
    assert!(end.is_empty() && !said.is_empty());
    assert!(said.iter().all(|read| read[..2] == 3_277i16.to_le_bytes()));
    assert!(!microphone.taken());

    let failed = |why| {
        let microphone = Microphone::new(Arc::new(Mic(Some(why))));
        let error = Open::new(microphone.clone()).open(Box::new(|_| {}));
        assert!(!microphone.taken());
        serde_json::to_value(error.unwrap_err()).unwrap()
    };
    assert_eq!(
        failed("no device"),
        json!({ "code": "microphone", "detail": "no device" })
    );
    let denied = failed("Access is denied. (0x80070005)");
    assert_eq!(denied, json!({ "code": "microphone_denied" }));
}

/// A block grows while it is said, and goes once the server has it; what it is stays until its words are where they go, and
/// for its account alone.
#[test]
fn what_is_said_is_kept_until_the_server_has_it() {
    let store = temp_store();
    let keep = |block, wav: &[u8]| {
        let about = format!("up to {block}");
        store.keep_recording("ana", "r", &about, Some((block, wav)))
    };
    store.keep_recording("ana", "r", "none yet", None).unwrap();
    keep(0, b"Hel").unwrap();
    keep(0, b"Hello").unwrap();
    keep(1, b"wor").unwrap();
    assert_eq!(store.recordings("ana").unwrap(), ["up to 1"]);
    assert_eq!(store.block("ana", "r", 0).unwrap().unwrap(), b"Hello");
    store.forget_block("ana", "r", 0).unwrap();
    assert_eq!(store.block("ana", "r", 0).unwrap(), None);
    assert!(store.recordings("luis").unwrap().is_empty());
    assert_eq!(store.block("luis", "r", 1).unwrap(), None);
    store.forget_recording("ana", "r").unwrap();
    assert!(store.recordings("ana").unwrap().is_empty());
    assert_eq!(store.block("ana", "r", 1).unwrap(), None);
}

/// A folder with `onnxruntime.dll`, `voices.json` (the voices as the server gives them) and `sounds.json` (each one's turns,
/// for Piper). The voices are downloaded into its `voices/`, and what they say goes to its `said/`:
/// `NEXUS_PIPER=<folder> cargo test --test flows piper_says_it -- --ignored --nocapture`
#[test]
#[ignore = "needs ONNX Runtime and Piper's voices"]
fn piper_says_it() {
    let dir = PathBuf::from(std::env::var_os("NEXUS_PIPER").expect("NEXUS_PIPER"));
    let voices: Vec<PiperVoice> = read(&dir, "voices.json");
    let piper = Piper::new(dir.join("onnxruntime.dll"), dir.join("voices"));
    let names: Vec<_> = voices.iter().map(|voice| voice.name.clone()).collect();
    piper.voices.ask(voices);
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    block_on(piper.voices.fetch(|| {}));
    assert_eq!(piper.voices.here(), names);
    say_all(&dir, |turns: &[PiperTurn]| piper.say(turns));
}

/// A folder with `sounds.json` (each one's turns, for Qwen) and the clips they name in `qwen/clips/`. What Qwen needs is
/// downloaded into its `qwen/` (2.4 GB) and what it says goes to its `said/`; `runtime/`, if there, has the Visual C++
/// runtime: `NEXUS_QWEN=<folder> cargo test --test flows qwen_says_it -- --ignored --nocapture`
#[test]
#[ignore = "needs a graphics card with 4.5 GB free"]
fn qwen_says_it() {
    let dir = PathBuf::from(std::env::var_os("NEXUS_QWEN").expect("NEXUS_QWEN"));
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let qwen = Qwen::new(dir.join("qwen"), dir.join("runtime"));
    let progress = |percent| print!("{percent}% ");
    block_on(pack::download(&qwen.dir, progress, &Default::default())).unwrap();
    assert!(qwen.ready() && pack::size_mb(&qwen.dir) == 0);
    let (_wanted, wanted) = watch::channel(());
    let say = |turns: &[QwenTurn]| qwen.say(turns, &mut qwen.cuts(), &mut wanted.clone());
    say_all(&dir, say);
    qwen.rest();
    let started = Instant::now();
    qwen.prepare();
    println!("prepared in {} ms", started.elapsed().as_millis());
    // With its own memory taken there is less than it needs free, and it speaks all the same.
    assert_eq!(qwen.speaks_on(), Some("card"));
    say_all(&dir, say);
    assert_eq!(qwen.failure(), None);
}

fn read<T: DeserializeOwned>(dir: &Path, name: &str) -> T {
    serde_json::from_slice(&std::fs::read(dir.join(name)).unwrap()).unwrap()
}

fn say_all<Turn: DeserializeOwned>(
    dir: &Path,
    say: impl Fn(&[Turn]) -> Result<Vec<Clip>, PortError>,
) {
    let sounds: Vec<Vec<Turn>> = read(dir, "sounds.json");
    std::fs::create_dir_all(dir.join("said")).unwrap();
    for (at, turns) in sounds.iter().enumerate() {
        let started = Instant::now();
        let made = sound(say(turns).unwrap()).unwrap();
        let ms = started.elapsed().as_millis();
        println!("{at}: {} bytes in {ms} ms", made.len());
        std::fs::write(dir.join(format!("said/{at}.flac")), made).unwrap();
    }
}

/// What each clip was heard as, to compare with what it says:
/// `NEXUS_WHISPER_MODEL=<ggml file> NEXUS_WHISPER_CLIPS=<folder with clips.json> cargo test …`. `clips.json`:
/// `[{ file, language, text, pauses }]`, 16 kHz mono WAVs; the answer goes to `heard-<model>.json` beside it.
#[test]
#[ignore = "needs a Whisper model and clips"]
fn clips_are_heard_word_by_word() {
    let model = std::env::var_os("NEXUS_WHISPER_MODEL").expect("NEXUS_WHISPER_MODEL");
    let clips = std::env::var_os("NEXUS_WHISPER_CLIPS").expect("NEXUS_WHISPER_CLIPS");
    let dir = Path::new(&clips);
    let list = std::fs::read(dir.join("clips.json")).unwrap();
    let mut list: Vec<Value> = serde_json::from_slice(&list).unwrap();
    let stt = WhisperStt::new(model.into());
    let mut name = "";
    for clip in &mut list {
        let file = dir.join(format!("{}.wav", clip["file"].as_str().unwrap()));
        let samples: Vec<f32> = hound::WavReader::open(file)
            .unwrap()
            .into_samples::<i16>()
            .map(|s| f32::from(s.unwrap()) / 32_768.0)
            .collect();
        let language = clip["language"].as_str().unwrap().to_string();
        let prompt = clip["prompt"].as_str().map(str::to_string);
        let started = Instant::now();
        let heard = stt
            .words(&samples, &language, prompt.as_deref())
            .unwrap();
        clip["ms"] = json!(started.elapsed().as_millis() as u64);
        name = heard.model;
        clip["heard"] = json!(heard);
    }
    let answer = serde_json::to_vec_pretty(&list).unwrap();
    std::fs::write(dir.join(format!("heard-{name}.json")), answer).unwrap();
}
