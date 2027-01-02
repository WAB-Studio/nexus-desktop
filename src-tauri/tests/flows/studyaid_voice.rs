//! RF-35: what the student says is heard on this PC, and what they hear is made there. The tests with real models are
//! opt-in; what they need is in each one's comment.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use axum::body::Bytes;
use axum::http::StatusCode;
use axum::routing::post;
use axum::{Json, Router};
use nexus_lib::adapters::piper::Piper;
use nexus_lib::adapters::piper::voices::Voice as PiperVoice;
use nexus_lib::adapters::qwen::{Qwen, pack};
use nexus_lib::adapters::speaking::{Clip, Engine, Recipe, SpeakError, Speaker, Turn};
use nexus_lib::adapters::studyaid::StudyAidError;
use nexus_lib::adapters::studyaid::events::Event;
use nexus_lib::adapters::whisper::WhisperStt;
use nexus_lib::modules::studyaid::ahead::to_say;
use nexus_lib::modules::studyaid::listening::{Listening, Microphone};
use nexus_lib::modules::studyaid::voice::{RECIPE, Voice, VoiceError};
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
    fn words(
        &self,
        _: &[f32],
        _: &str,
        prompt: Option<&str>,
        _: &dyn Fn(u8),
    ) -> Result<Heard, PortError> {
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
        let answer = voice
            .answer("en-US", Some("She don't like it."), &|_| {})
            .unwrap();
        assert!(!microphone.taken());
        let error = voice.send(&backend, answer).await.unwrap_err();
        assert!(
            matches!(error, VoiceError::Server(StudyAidError::Restarting)),
            "{error}"
        );
        // Asked again with nothing recording: the same one goes, and only as what it is.
        assert!(matches!(voice.stop("en"), Err(VoiceError::NotRecording)));
        let answer = voice.answer("en-US", None, &|_| {}).unwrap();
        voice.send(&backend, answer).await.unwrap()
    });
    assert_eq!(take.heard["words"][1]["word"], " goed");
    let took = took.lock().unwrap();
    assert_eq!(took[0], took[1]);
    assert_eq!(took[1].1["language"], "en-US");
    assert_eq!(voice.taken(&take.path).as_ref(), Some(&took[1].0));
    assert_eq!(voice.taken("/voice/taken/another"), None);
    assert!(matches!(
        voice.answer("en-US", None, &|_| {}),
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

/// Says `NAME` as its only sample's loudness, or why not.
struct Said(&'static str, bool, Result<f32, &'static str>);

impl Engine for Said {
    fn name(&self) -> &'static str {
        self.0
    }
    fn can(&self, _: &[Turn]) -> bool {
        self.1
    }
    fn say(&self, turns: &[Turn]) -> Result<Vec<Clip>, SpeakError> {
        let loudness = self.2.map_err(|why| PortError::Failed(why.into()))?;
        let clip = Clip {
            rate: 16_000,
            samples: vec![loudness; 1_600],
        };
        Ok(vec![clip; turns.len()])
    }
}

/// A folder of its own, deleted at the end.
struct Folder(PathBuf);

impl Folder {
    fn new() -> Self {
        Self(std::env::temp_dir().join(format!("nexus-voice-{}", uuid::Uuid::new_v4())))
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn a_sound_is_never_missing_when_the_best_engine_fails() {
    let dir = Folder::new();
    let recipe: Recipe = serde_json::from_value(
        json!({ "key": "k", "turns": [{ "voice": "joe", "sentences": [[1]] }] }),
    )
    .unwrap();
    let speaker = |best: Said| {
        let engines: Vec<Arc<dyn Engine>> =
            vec![Arc::new(best), Arc::new(Said("piper", true, Ok(0.5)))];
        Speaker::new(engines, dir.0.clone())
    };
    let by = |best| speaker(best).speak(&recipe).unwrap().name;
    assert_eq!(by(Said("qwen", true, Err("no room"))), "k.piper.flac");
    assert_eq!(by(Said("qwen", false, Ok(1.0))), "k.piper.flac");
    // What the other said before does not stand for it.
    assert_eq!(by(Said("qwen", true, Ok(1.0))), "k.qwen.flac");
    // Made once.
    assert_eq!(by(Said("qwen", true, Err("gone"))), "k.qwen.flac");
}

#[test]
fn a_persons_recording_plays_as_it_came_and_signing_out_forgets_it() {
    let dir = Folder::new();
    let asked = Arc::new(AtomicUsize::new(0));
    let times = asked.clone();
    let audio = async move |axum::extract::Path(id): axum::extract::Path<String>| {
        times.fetch_add(1, Ordering::SeqCst);
        let kind = [("content-type", "audio/ogg")];
        match id.as_str() {
            "0000000a1" => Ok((kind, "OggS, whole")),
            _ => Err(StatusCode::NOT_FOUND),
        }
    };
    let audio = Arc::new(audio);
    let route = axum::routing::get(async move |id| audio(id).await);
    let credit =
        json!({ "speaker": "Ana", "licence": "CC BY 4.0", "url": "https://example.org/1" });
    let recipe = |id: &str| -> Recipe {
        let recording = json!({ "id": id, "credit": credit });
        let turns = json!([{ "voice": "joe", "sentences": [[1]] }]);
        serde_json::from_value(json!({ "key": "k", "recording": recording, "turns": turns }))
            .unwrap()
    };
    let there = dir.0.join("voices/en.onnx");
    std::fs::create_dir_all(there.parent().unwrap()).unwrap();
    std::fs::write(&there, b"a voice").unwrap();
    let piper = Piper::new(dir.0.join("onnxruntime.dll"), dir.0.join("voices"));
    let qwen = Qwen::new(dir.0.join("qwen"), dir.0.clone());
    let microphone = Microphone::new(Arc::new(Mic(None)));
    let voice = Voice::new(listening(&microphone), piper, qwen, dir.0.join("spoken"));
    block_on(async {
        let routes = Router::new().route("/api/bank/{id}/audio", route);
        let (backend, _) = studyaid(routes).await;
        for _ in 0..2 {
            let (sound, by) = voice.sound(&backend, recipe("0000000a1")).await.unwrap();
            assert_eq!(
                (sound.kind, &sound.bytes[..]),
                ("audio/ogg", &b"OggS, whole"[..])
            );
            assert_eq!(json!(by), credit);
        }
        assert_eq!(asked.load(Ordering::SeqCst), 1);
        // Without it, the turns are said: here no voice has come yet.
        let gone = voice.sound(&backend, recipe("0000000a2")).await;
        assert!(matches!(gone, Err(SpeakError::NotHere)));
    });
    let kept = "/voice/spoken/0000000a1.ogg";
    assert_eq!(voice.kept(kept), Some(("audio/ogg", b"OggS, whole".into())));
    assert_eq!(voice.kept("/voice/spoken/../voices/en.onnx"), None);
    voice.forget();
    assert_eq!(voice.kept(kept), None);
    assert!(there.exists());
}

/// RF-35: an exercise said ahead speaks with one voice: all of it is kept or nothing, and nothing once it was heard.
#[test]
fn what_is_said_ahead_is_one_voice() {
    let dir = Folder::new();
    let recipe = |key: &str| -> Recipe {
        let turns = json!([{ "voice": "joe", "sentences": [[1]] }]);
        serde_json::from_value(json!({ "key": key, "turns": turns })).unwrap()
    };
    let qwen = Said("qwen", false, Ok(1.0));
    let piper: Arc<dyn Engine> = Arc::new(Said("piper", true, Ok(0.5)));
    let speaker = Speaker::new(vec![piper], dir.0.clone());
    let made = |key: &str| speaker.made_by(&qwen, &recipe(key)).is_some();
    let keep = |keys: [&str; 2], wanted| {
        let said = |key| (recipe(key), qwen.say(&recipe(key).turns).unwrap());
        (speaker.keep_ahead(&qwen, keys.map(said).into(), || wanted)).unwrap();
    };
    keep(["a", "b"], true);
    assert!(made("a") && made("b"));
    // Signed out meanwhile.
    keep(["c", "d"], false);
    assert!(!made("c") && !made("d"));
    // The student was faster.
    speaker.speak(&recipe("f")).unwrap();
    keep(["e", "f"], true);
    assert!(!made("e") && !made("f"));
}

/// RF-35: what there is to say comes from what the server tells is new, and never half of it.
#[test]
fn what_is_new_is_said_ahead() {
    let busy = Arc::new(AtomicUsize::new(200));
    let status = busy.clone();
    let answer = move |request: axum::extract::Request| {
        let status = status.load(Ordering::SeqCst) as u16;
        async move {
            let path = request.uri().path().to_string();
            let body = axum::body::to_bytes(request.into_body(), 1_000)
                .await
                .unwrap();
            let recipe = |key: &str| json!({ "key": key, "turns": [] });
            let recording = json!({ "id": "r", "credit": { "speaker": "Ana", "url": "u" } });
            let (code, answer) = match path.as_str() {
                "/api/exercises/e/files/work.json" => {
                    let parts = json!({ "parts": [{ "id": "a" }, { "id": "b" }, { "id": "c" }, { "id": "d" }] });
                    (200, json!({ "version": "1", "content": parts.to_string() }))
                }
                "/api/exercises/e/learn" => (
                    200,
                    json!({ "lesson": { "blocks": [{ "items": [{ "id": "i" }] }] } }),
                ),
                "/api/exercises/e/parts/a/audio" => (status, recipe("a")),
                // From memory: once it was said.
                "/api/exercises/e/parts/b/audio" => (409, json!({})),
                "/api/exercises/e/parts/d/audio" => (
                    200,
                    json!({ "key": "d", "turns": [], "recording": recording }),
                ),
                "/api/exercises/e/lesson/i/first/audio" => (200, recipe("i")),
                "/api/curriculum" => (
                    200,
                    json!({ "tracks": [{ "id": "t", "targetLanguage": "en-US" }] }),
                ),
                "/api/manual/t/1" => {
                    let body = "Hear it:\n\n```mouth\nsh | ship | rec1\ns@es | seis\n```\n\n```say\nI went.\n```\n";
                    let section = |id| json!({ "id": id, "blocks": [{ "body": body }] });
                    (
                        200,
                        json!({ "chapters": [{ "sections": [section("old"), section("new")] }] }),
                    )
                }
                "/api/tts" => (200, recipe(&String::from_utf8_lossy(&body))),
                _ => (404, json!({})),
            };
            let code = StatusCode::from_u16(code).unwrap();
            (code, [("content-type", RECIPE)], answer.to_string())
        }
    };
    let keys = |event: &str, data: Value| {
        let news = Event {
            event: event.into(),
            data,
        };
        let routes = Router::new().fallback(answer.clone());
        let new = block_on(async { to_say(&studyaid(routes).await.0, &news).await });
        new.map(|new| -> Vec<Vec<String>> {
            let keys = |recipes: Vec<Recipe>| recipes.into_iter().map(|its| its.key).collect();
            new.into_iter().map(keys).collect()
        })
    };
    let exercise = || keys("exercise_generated", json!({ "exerciseId": "e" }));
    assert_eq!(exercise(), Some(vec![vec!["a".into(), "i".into()]]));
    for deploying in [503, 429] {
        busy.store(deploying, Ordering::SeqCst);
        assert_eq!(exercise(), None);
    }
    let manual = json!({ "track": "t", "level": 1, "sections": ["new"] });
    let word = |text: &str, language: &str| {
        vec![json!({ "text": text, "language": language }).to_string()]
    };
    let words = vec![word("seis", "es"), word("I went.", "en-US")];
    assert_eq!(keys("manual_written", manual), Some(words));
    assert_eq!(keys("cards_added", json!({})), None);
}

/// A folder with `onnxruntime.dll`, `voices.json` (the voices as the page gives them) and `recipes.json`. The voices are
/// downloaded into its `voices/`, and what they say goes to its `spoken/`:
/// `NEXUS_PIPER=<folder> cargo test --test flows a_recipe_becomes_a_sound -- --ignored --nocapture`
#[test]
#[ignore = "needs ONNX Runtime and Piper's voices"]
fn a_recipe_becomes_a_sound() {
    let dir = PathBuf::from(std::env::var_os("NEXUS_PIPER").expect("NEXUS_PIPER"));
    let read = |name: &str| std::fs::read(dir.join(name)).unwrap();
    let voices: Vec<PiperVoice> = serde_json::from_slice(&read("voices.json")).unwrap();
    let piper = Arc::new(Piper::new(dir.join("onnxruntime.dll"), dir.join("voices")));
    piper.voices.ask(voices);
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    block_on(piper.voices.fetch(|| {}));
    assert_eq!(piper.voices.standing(), Default::default());
    say_all(piper, &dir);
}

/// A folder with `recipes.json` and the clips they name in `qwen/clips/`. What Qwen needs is downloaded into its `qwen/`
/// (2.4 GB) and what it says goes to its `spoken/`; `runtime/`, if there, has the Visual C++ runtime:
/// `NEXUS_QWEN=<folder> cargo test --test flows qwen_says_a_recipe -- --ignored --nocapture`
#[test]
#[ignore = "needs a graphics card with 4.5 GB free"]
fn qwen_says_a_recipe() {
    let dir = PathBuf::from(std::env::var_os("NEXUS_QWEN").expect("NEXUS_QWEN"));
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let qwen = Arc::new(Qwen::new(dir.join("qwen"), dir.join("runtime")));
    let progress = |percent| print!("{percent}% ");
    block_on(pack::download(&qwen.dir, progress, &Default::default())).unwrap();
    assert!(qwen.ready() && pack::size_mb(&qwen.dir) == 0);
    say_all(qwen.clone(), &dir);
    qwen.rest();
    let started = Instant::now();
    qwen.prepare();
    println!("prepared in {} ms", started.elapsed().as_millis());
    say_all(qwen.clone(), &dir);
    assert_eq!(qwen.failure(), None);
}

fn say_all(engine: Arc<dyn Engine>, dir: &Path) {
    let recipes = std::fs::read(dir.join("recipes.json")).unwrap();
    let recipes: Vec<Recipe> = serde_json::from_slice(&recipes).unwrap();
    let speaker = Speaker::new(vec![engine], dir.join("spoken"));
    speaker.forget();
    for recipe in &recipes {
        let started = Instant::now();
        let made = speaker.speak(recipe).unwrap();
        let first = started.elapsed().as_millis();
        let started = Instant::now();
        assert_eq!(made, speaker.speak(recipe).unwrap());
        let again = started.elapsed().as_millis();
        println!(
            "{}: {} bytes in {first} ms, then in {again} ms",
            made.name,
            made.bytes.len()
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
        let heard = stt
            .words(&samples, &language, prompt.as_deref(), &|_| {})
            .unwrap();
        clip["ms"] = json!(started.elapsed().as_millis() as u64);
        name = heard.model;
        clip["heard"] = json!(heard);
    }
    let answer = serde_json::to_vec_pretty(&list).unwrap();
    std::fs::write(dir.join(format!("heard-{name}.json")), answer).unwrap();
}
