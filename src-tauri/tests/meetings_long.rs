//! A long meeting's final transcription (RF-30): each channel goes to the fake Deepgram whole, in ONE request, as mono
//! FLAC well under Deepgram's limit, so the voices are diarized over the whole meeting and the times come back as
//! they are.

use std::path::Path;
use std::sync::Mutex;

use async_trait::async_trait;
use hound::{SampleFormat, WavSpec, WavWriter};
use nexus_lib::modules::meetings::recorder::Channel;
use nexus_lib::modules::meetings::transcript;
use nexus_lib::ports::PortError;
use nexus_lib::ports::transcription::{Transcriber, Utterance};
use tauri::async_runtime::block_on;

/// A low rate keeps an hour of chunks small on disk.
const RATE: u32 = 100;
const MINUTE: usize = 60 * RATE as usize;
const HOUR: usize = 60 * MINUTE;

/// What one request carried: diarized, its channels, its samples, the upload's size.
type Request = (bool, u32, Vec<i16>, u64);

#[derive(Default)]
struct FakeDeepgram(Mutex<Vec<Request>>);

#[async_trait]
impl Transcriber for FakeDeepgram {
    async fn transcribe(
        &self,
        audio: &Path,
        diarize: bool,
        _language: Option<&str>,
    ) -> Result<Vec<Utterance>, PortError> {
        let mut flac = claxon::FlacReader::open(audio).unwrap();
        let channels = flac.streaminfo().channels;
        let samples = flac.samples().map(|s| s.unwrap() as i16).collect();
        let size = std::fs::metadata(audio).unwrap().len();
        self.0
            .lock()
            .unwrap()
            .push((diarize, channels, samples, size));
        let line = |start_ms, speaker| Utterance {
            start_ms,
            end_ms: start_ms + 500,
            speaker,
            text: "Hi.".into(),
        };
        // The same voice at the start and near the end: one request, one numbering.
        Ok(if diarize {
            vec![
                line(1_000, Some(0)),
                line(2_000, Some(1)),
                line(3_500_000, Some(0)),
            ]
        } else {
            vec![line(3_000, None), line(3_590_000, None)]
        })
    }
}

/// An hour of one channel in the recorder's one-minute chunks; `stereo` frames are (7, 9).
fn record(dir: &Path, channel: &str, stereo: bool) {
    let spec = WavSpec {
        channels: if stereo { 2 } else { 1 },
        sample_rate: RATE,
        bits_per_sample: 16,
        sample_format: SampleFormat::Int,
    };
    for chunk in 0..60 {
        let mut wav =
            WavWriter::create(dir.join(format!("{channel}-{chunk:04}.wav")), spec).unwrap();
        for _ in 0..MINUTE {
            wav.write_sample(7i16).unwrap();
            if stereo {
                wav.write_sample(9i16).unwrap();
            }
        }
        wav.finalize().unwrap();
    }
}

#[test]
fn a_long_meeting_goes_whole_in_one_compressed_request_per_channel() {
    block_on(async {
        let dir = std::env::temp_dir().join(format!("nexus-long-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        record(&dir, "app", true);
        record(&dir, "mic", false);
        let deepgram = FakeDeepgram::default();

        let app = transcript::heard(&dir, Channel::App, &deepgram, None)
            .await
            .unwrap();
        let mic = transcript::heard(&dir, Channel::Mic, &deepgram, None)
            .await
            .unwrap();

        // One request per channel, the whole hour in each, downmixed to mono and compressed below the WAV's size.
        let sent = deepgram.0.lock().unwrap();
        assert_eq!(sent.len(), 2);
        for ((diarize, channels, samples, size), (diarized, mono)) in
            sent.iter().zip([(true, 8), (false, 7)])
        {
            assert_eq!((*diarize, *channels, samples.len()), (diarized, 1, HOUR));
            assert!(samples.iter().all(|&s| s == mono));
            assert!(*size < (HOUR * 2) as u64, "{size} bytes isn't compressed");
        }
        // The times and voices as Deepgram answered them, across the whole meeting.
        let at = |u: &Utterance| (u.start_ms, u.speaker);
        assert_eq!(
            app.iter().map(at).collect::<Vec<_>>(),
            [(1_000, Some(0)), (2_000, Some(1)), (3_500_000, Some(0))]
        );
        assert_eq!(
            mic.iter().map(at).collect::<Vec<_>>(),
            [(3_000, None), (3_590_000, None)]
        );
        let left: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .filter(|name| name.contains("upload"))
            .collect();
        assert!(left.is_empty(), "{left:?}");
        std::fs::remove_dir_all(dir).unwrap();
    });
}
