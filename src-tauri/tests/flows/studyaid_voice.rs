//! RF-35: what the student says is heard on this PC, and what they hear is made there. The two tests with real models
//! are opt-in; what they need is in each one's comment.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use axum::body::Bytes;
use axum::http::StatusCode;
use axum::routing::post;
use axum::{Json, Router};
use nexus_lib::adapters::piper::voices::Voice as PiperVoice;
use nexus_lib::adapters::piper::{Piper, Recipe, SpeakError};
use nexus_lib::adapters::studyaid::StudyAidError;
use nexus_lib::adapters::whisper::WhisperStt;
use nexus_lib::modules::studyaid::listening::{Listening, Microphone};
use nexus_lib::modules::studyaid::voice::{Voice, VoiceError};
use nexus_lib::ports::PortError;
use nexus_lib::ports::audio::{AudioCapture, AudioSource, AudioStream};
use nexus_lib::ports::speech::{Heard, Listener, SpeechToText, Word};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;

use crate::studyaid_backend::studyaid;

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

/// Fails the first time.
#[derive(Default)]
struct Ear(AtomicUsize);

impl SpeechToText for Ear {
    fn prepare(&self) -> Result<(), PortError> {
        Ok(())
    }
    fn transcribe(&self, _: &[f32], languages: &[&str]) -> Result<String, PortError> {
        if self.0.fetch_add(1, Ordering::SeqCst) == 0 {
            return Err(PortError::Failed("out of memory".into()));
        }
        Ok(format!(" in {languages:?} "))
    }
}

impl Listener for Ear {
    fn words(&self, _: &[f32], _: &str, prompt: Option<&str>) -> Result<Heard, PortError> {
        assert_eq!(prompt, Some("She don't like it."));
        Ok(Heard {
            model: "small",
            text: "I goed".into(),
            words: [("I", 0.75), (" goed", 0.5)]
                .map(|(word, probability)| Word {
                    word: word.into(),
                    probability,
                })
                .into(),
            pauses: 1,
            seconds: 1.5,
        })
    }
}

fn listening(microphone: &Microphone) -> Listening {
    Listening::new(Arc::new(Ear::default()), microphone.clone())
}

/// Records until `seconds` of it, which come faster than they would.
fn record(voice: &Listening, seconds: f64) {
    let (told, levels) = std::sync::mpsc::channel();
    voice
        .start(move |level| {
            let _ = told.send(level);
        })
        .unwrap();
    let level = levels.iter().find(|level| level.seconds >= seconds);
    assert!((level.unwrap().db - -20.0).abs() < 0.1);
}

/// What a form has under `name`.
fn part(form: &[u8], name: &str) -> Vec<u8> {
    let find = |all: &[u8], what: &[u8]| all.windows(what.len()).position(|at| at == what).unwrap();
    let head = format!("name=\"{name}\"");
    let from = &form[find(form, head.as_bytes())..];
    let body = &from[find(from, b"\r\n\r\n") + 4..];
    body[..find(body, b"\r\n--")].to_vec()
}

#[test]
fn an_answer_waits_until_the_server_has_it() {
    /// The sound, and what was heard in it.
    type Sent = (Vec<u8>, Value);
    let took: Arc<Mutex<Vec<Sent>>> = Arc::default();
    let (tries, server) = (AtomicUsize::new(0), took.clone());
    let keep = async move |form: Bytes| {
        let audio = part(&form, "audio");
        let recording: Value = serde_json::from_slice(&part(&form, "recording")).unwrap();
        let heard = recording["heard"].clone();
        server.lock().unwrap().push((audio, recording));
        match tries.fetch_add(1, Ordering::SeqCst) {
            0 => Err(StatusCode::SERVICE_UNAVAILABLE),
            _ => Ok(Json(
                json!({ "recording": "20261221-101500-abc123", "heard": heard }),
            )),
        }
    };
    let keep = Arc::new(keep);
    let route = post(async move |form: Bytes| keep(form).await);
    let microphone = Microphone::new(Arc::new(Mic(None)));
    let voice = listening(&microphone);
    record(&voice, 1.0);
    // One at a time: the bar can't dictate, and "Hey Nexus" pauses.
    assert!(microphone.taken());
    assert!(microphone.record(1, Box::new(|_| {})).is_none());
    let take = block_on(async {
        let routes = Router::new().route("/api/speech/recordings", route);
        let (backend, _) = studyaid(routes).await;
        let answer = voice.answer("en-US", Some("She don't like it.")).unwrap();
        assert!(!microphone.taken());
        let error = voice.send(&backend, answer).await.unwrap_err();
        assert!(
            matches!(error, VoiceError::Server(StudyAidError::Restarting)),
            "{error}"
        );
        // Asked again with nothing recording: the same one goes, and only as what it is.
        assert!(matches!(voice.stop("en"), Err(VoiceError::NotRecording)));
        let answer = voice.answer("en-US", None).unwrap();
        voice.send(&backend, answer).await.unwrap()
    });
    assert_eq!(take.heard["words"][1]["word"], " goed");
    let took = took.lock().unwrap();
    assert_eq!(took[0], took[1]);
    assert_eq!(took[1].1["language"], "en-US");
    assert_eq!(voice.taken(&take.path).as_ref(), Some(&took[1].0));
    assert_eq!(voice.taken("/voice/taken/another"), None);
    assert!(matches!(
        voice.answer("en-US", None),
        Err(VoiceError::NotRecording)
    ));
}

#[test]
fn a_dictation_is_only_its_text_and_a_failed_microphone_says_so() {
    let microphone = Microphone::new(Arc::new(Mic(None)));
    let there = listening(&microphone);
    record(&there, 0.5);
    // What was said is not lost with the first try.
    let error = there.stop("es-ES").unwrap_err();
    assert!(matches!(error, VoiceError::Transcription(_)), "{error}");
    assert_eq!(there.stop("es-ES").unwrap(), r#"in ["es"]"#);
    record(&there, 0.5);
    there.cancel();
    assert!(matches!(there.stop("es"), Err(VoiceError::NotRecording)));

    let failed = |why| {
        let microphone = Microphone::new(Arc::new(Mic(Some(why))));
        let error = listening(&microphone).start(|_| {}).unwrap_err();
        assert!(!microphone.taken());
        serde_json::to_value(error).unwrap()
    };
    assert_eq!(
        failed("no device"),
        json!({ "code": "microphone", "detail": "no device" })
    );
    let denied = failed("Access is denied. (0x80070005)");
    assert_eq!(denied, json!({ "code": "microphone_denied" }));
}

#[test]
fn signing_out_leaves_the_voices_and_nothing_said() {
    let dir = std::env::temp_dir().join(format!("nexus-voice-{}", uuid::Uuid::new_v4()));
    let (said, there) = (dir.join("spoken/abc.flac"), dir.join("voices/en.onnx"));
    // A FLAC's header: 1 s at 16 kHz.
    let mut flac = b"fLaC".to_vec();
    flac.resize(18, 0);
    flac.extend(((16_000u64 << 44) | 16_000).to_be_bytes());
    for (file, text) in [(&said, &flac[..]), (&there, b"a voice")] {
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    }
    let piper = Piper::new(dir.join("onnxruntime.dll"), &dir);
    let voice = Voice::new(listening(&Microphone::new(Arc::new(Mic(None)))), piper);
    assert_eq!(voice.sound("/voice/spoken/abc"), Some(flac));
    voice.forget();
    assert_eq!(voice.sound("/voice/spoken/abc"), None);
    assert!(there.exists());
    std::fs::remove_dir_all(dir).unwrap();
}

/// A folder with `onnxruntime.dll`, `voices.json` (the voices as the page gives them) and `recipes.json`. The voices are
/// downloaded into its `voices/`, and what they say goes to its `spoken/`:
/// `NEXUS_PIPER=<folder> cargo test --test flows a_recipe_becomes_a_sound -- --ignored --nocapture`
#[test]
#[ignore = "needs ONNX Runtime and Piper's voices"]
fn a_recipe_becomes_a_sound() {
    let dir = PathBuf::from(std::env::var_os("NEXUS_PIPER").expect("NEXUS_PIPER"));
    let read = |name: &str| std::fs::read(dir.join(name)).unwrap();
    let recipes: Vec<Recipe> = serde_json::from_slice(&read("recipes.json")).unwrap();
    let voices: Vec<PiperVoice> = serde_json::from_slice(&read("voices.json")).unwrap();
    let piper = Piper::new(dir.join("onnxruntime.dll"), &dir);
    let mut recipe = recipes[0].clone();
    assert!(matches!(piper.speak(&recipe), Err(SpeakError::NotHere)));
    piper.voices.ask(voices);
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    block_on(piper.voices.fetch(|| {}));
    let standing = piper.voices.standing();
    assert_eq!(standing, Default::default());
    recipe.key = "../outside".into();
    assert!(matches!(piper.speak(&recipe), Err(SpeakError::Failed(_))));
    for recipe in &recipes {
        let started = Instant::now();
        let made = piper.speak(recipe).unwrap();
        let first = started.elapsed();
        let started = Instant::now();
        let again = piper.speak(recipe).unwrap();
        assert_eq!(made.seconds, again.seconds);
        println!(
            "{}: {:.2} s of sound in {} ms, then in {} ms",
            recipe.key,
            made.seconds,
            first.as_millis(),
            started.elapsed().as_millis()
        );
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
        let heard = stt.words(&samples, &language, prompt.as_deref()).unwrap();
        clip["ms"] = json!(started.elapsed().as_millis() as u64);
        name = heard.model;
        clip["heard"] = json!(heard);
    }
    let answer = serde_json::to_vec_pretty(&list).unwrap();
    std::fs::write(dir.join(format!("heard-{name}.json")), answer).unwrap();
}
