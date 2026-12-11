//! Meetings' final transcription over a bad network (RF-30, RNF-18): the real Deepgram adapter against a raw TCP
//! fake that answers 5xx, cuts the connection mid-upload or mid-answer, and stalls past the timeout. Every cut is
//! retried later (`Unavailable`); the channel is uploaded whole, in order, and once it is answered never again.

use std::collections::{BTreeMap, VecDeque};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use hound::{SampleFormat, WavSpec, WavWriter};
use nexus_lib::adapters::deepgram::{self, Deepgram};
use nexus_lib::adapters::mcp::McpServers;
use nexus_lib::adapters::supabase::{SupabaseAuth, SupabaseConfig};
use nexus_lib::modules::meetings::recorder::Channel;
use nexus_lib::modules::meetings::transcript;
use nexus_lib::ports::{PortError, SecretStore};
use tauri::async_runtime::{block_on, spawn};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

mod common;

const RATE: u32 = 16_000;
/// Samples per chunk: three chunks make a channel big enough that a cut lands mid-upload.
const CHUNK: usize = 40_000;
const ANSWER: &str = r#"{"results":{"utterances":[{"start":0.5,"end":2.0,"speaker":1,"transcript":"Hello there."}]}}"#;

#[derive(Clone, Copy, Debug)]
enum Fault {
    ServerError,
    DropUpload,
    DropAnswer,
    Stall,
    NotJson,
    Answer,
}

/// What the fake received: every whole upload.
#[derive(Default)]
struct Seen {
    uploads: Vec<Vec<u8>>,
}

async fn serve(faults: Vec<Fault>, seen: Arc<Mutex<Seen>>) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let faults = Arc::new(Mutex::new(VecDeque::from(faults)));
    spawn(async move {
        loop {
            let (socket, _) = listener.accept().await.unwrap();
            let fault = faults
                .lock()
                .unwrap()
                .pop_front()
                .expect("an unplanned request");
            spawn(answer(socket, fault, seen.clone()));
        }
    });
    base
}

async fn answer(mut socket: TcpStream, fault: Fault, seen: Arc<Mutex<Seen>>) {
    let mut head = Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        let mut byte = [0];
        if socket.read(&mut byte).await.unwrap_or(0) == 0 {
            return;
        }
        head.push(byte[0]);
    }
    let head = String::from_utf8_lossy(&head).to_lowercase();
    assert!(head.contains("authorization: token dg-test"), "{head}");
    if let Fault::DropUpload = fault {
        return; // closed with the upload still coming
    }
    let length: usize = head
        .lines()
        .find_map(|l| l.strip_prefix("content-length: "))
        .and_then(|n| n.trim().parse().ok())
        .expect("a content length");
    let mut body = vec![0; length];
    socket.read_exact(&mut body).await.unwrap();
    seen.lock().unwrap().uploads.push(body);
    let reply = |status: &str, body: &str, length: usize| {
        format!(
            "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n{body}"
        )
    };
    let reply = match fault {
        Fault::ServerError => reply("503 Service Unavailable", "", 0),
        Fault::DropAnswer => reply("200 OK", &ANSWER[..20], ANSWER.len()),
        Fault::Stall => {
            tokio::time::sleep(Duration::from_secs(5)).await;
            return;
        }
        Fault::NotJson => reply("200 OK", "<html>", 6),
        Fault::Answer | Fault::DropUpload => reply("200 OK", ANSWER, ANSWER.len()),
    };
    let _ = socket.write_all(reply.as_bytes()).await;
    let _ = socket.shutdown().await;
}

/// Three chunks of the app channel; sample `n` of the meeting is `n % 30000`, so the order can be checked.
fn record(dir: &Path) {
    let spec = WavSpec {
        channels: 1,
        sample_rate: RATE,
        bits_per_sample: 16,
        sample_format: SampleFormat::Int,
    };
    for chunk in 0..3 {
        let mut wav = WavWriter::create(dir.join(format!("app-{chunk:04}.wav")), spec).unwrap();
        for n in chunk * CHUNK..(chunk + 1) * CHUNK {
            wav.write_sample((n % 30_000) as i16).unwrap();
        }
        wav.finalize().unwrap();
    }
}

fn deepgram(base: &str) -> Deepgram {
    let secrets = Arc::new(common::FakeSecrets::default());
    secrets.set(deepgram::KEY, "dg-test").unwrap();
    let config = SupabaseConfig {
        url: base.into(),
        publishable_key: "sb_publishable_test".into(),
    };
    let auth = Arc::new(SupabaseAuth::new(config, secrets.clone()));
    let apps = BTreeMap::from([("deepgram".to_string(), base.to_string())]);
    let servers = Arc::new(McpServers::new(apps, auth));
    Deepgram::with_timeout(secrets, servers, Duration::from_secs(1))
}

fn unavailable(result: Result<Vec<nexus_lib::ports::transcription::Utterance>, PortError>) {
    assert!(
        matches!(result, Err(PortError::Unavailable(_))),
        "{result:?}"
    );
}

#[test]
fn network_cuts_are_retried_and_the_channel_is_paid_for_once() {
    block_on(async {
        let dir = std::env::temp_dir().join(format!("nexus-deepgram-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        record(&dir);
        let seen = Arc::new(Mutex::new(Seen::default()));
        let faults = vec![
            Fault::ServerError,
            Fault::DropUpload,
            // R-MEET-01: a connection cut while the answer arrives was a failure for good, never retried.
            Fault::DropAnswer,
            Fault::Stall,
            Fault::Answer,
        ];
        let base = serve(faults, seen.clone()).await;
        let deepgram = deepgram(&base);
        let heard = || transcript::heard(&dir, Channel::App, &deepgram, None);

        for _ in 0..4 {
            unavailable(heard().await);
            assert!(!transcript::cache(&dir, Channel::App).exists());
        }
        let utterances = heard().await.unwrap();
        assert_eq!(utterances.len(), 1);
        assert_eq!(
            (utterances[0].start_ms, utterances[0].speaker),
            (500, Some(1))
        );
        // Cached: asking again sends nothing (the fake has no more answers planned).
        assert_eq!(heard().await.unwrap(), utterances);

        // Every upload that arrived whole was the channel's three chunks in order, with nothing left out.
        let uploads = &seen.lock().unwrap().uploads;
        assert_eq!(uploads.len(), 4, "the cut upload never arrived whole");
        for upload in uploads {
            // Uploaded as FLAC (RF-30).
            let samples: Vec<i16> = claxon::FlacReader::new(&upload[..])
                .unwrap()
                .samples()
                .map(|s| s.unwrap() as i16)
                .collect();
            assert_eq!(samples.len(), 3 * CHUNK);
            assert!(
                samples
                    .iter()
                    .enumerate()
                    .all(|(n, &s)| s == (n % 30_000) as i16)
            );
        }
        // The joined upload is never left behind, and the timeout's one retry is forgotten once answered.
        let left: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .filter(|name| name.contains("upload"))
            .collect();
        assert!(left.is_empty(), "{left:?}");
        std::fs::remove_dir_all(dir).unwrap();
    });
}

#[test]
fn a_second_timeout_or_a_strange_answer_stops_the_retries() {
    block_on(async {
        let dir = std::env::temp_dir().join(format!("nexus-deepgram-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        record(&dir);
        let faults = vec![Fault::Stall, Fault::Stall, Fault::NotJson];
        let base = serve(faults, Arc::default()).await;
        let deepgram = deepgram(&base);
        let heard = || transcript::heard(&dir, Channel::App, &deepgram, None);

        // A timeout may have been charged: sent once more only, then the meeting waits for the person.
        unavailable(heard().await);
        assert!(matches!(heard().await, Err(PortError::Failed(_))));
        std::fs::remove_file(dir.join("app.upload-0.timed-out")).unwrap();
        assert!(matches!(heard().await, Err(PortError::Failed(_))));
        std::fs::remove_dir_all(dir).unwrap();
    });
}
