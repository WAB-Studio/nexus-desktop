//! A long meeting's final transcription (RF-30): each channel goes to the fake Deepgram in pieces of ~25 min, the
//! answers come back with absolute timestamps and each piece's voices kept apart, and a piece refused halfway is
//! the only one sent again on retry.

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

/// Two voices per app piece, one line per mic piece, each from the piece's own start. Keeps every piece's length
/// in samples; refuses the third request as too large.
#[derive(Default)]
struct FakeDeepgram(Mutex<Vec<(bool, u64)>>);

#[async_trait]
impl Transcriber for FakeDeepgram {
    async fn transcribe(
        &self,
        audio: &Path,
        diarize: bool,
        _language: Option<&str>,
    ) -> Result<Vec<Utterance>, PortError> {
        let samples = claxon::FlacReader::open(audio)
            .unwrap()
            .streaminfo()
            .samples
            .unwrap();
        let mut sent = self.0.lock().unwrap();
        sent.push((diarize, samples));
        if sent.len() == 3 {
            return Err(PortError::Failed(
                "Deepgram other: answered 413 Payload Too Large".into(),
            ));
        }
        let line = |start_ms, speaker| Utterance {
            start_ms,
            end_ms: start_ms + 500,
            speaker,
            text: "Hi.".into(),
        };
        Ok(if diarize {
            vec![line(1_000, Some(0)), line(2_000, Some(1))]
        } else {
            vec![line(3_000, None)]
        })
    }
}

/// An hour of one channel, in the recorder's one-minute chunks.
fn record(dir: &Path, channel: &str) {
    let spec = WavSpec {
        channels: 1,
        sample_rate: RATE,
        bits_per_sample: 16,
        sample_format: SampleFormat::Int,
    };
    for chunk in 0..60 {
        let mut wav =
            WavWriter::create(dir.join(format!("{channel}-{chunk:04}.wav")), spec).unwrap();
        for _ in 0..MINUTE {
            wav.write_sample(7i16).unwrap();
        }
        wav.finalize().unwrap();
    }
}

#[test]
fn a_long_meeting_is_sent_in_pieces_and_stitched_with_absolute_times() {
    block_on(async {
        let dir = std::env::temp_dir().join(format!("nexus-long-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        record(&dir, "app");
        record(&dir, "mic");
        let deepgram = FakeDeepgram::default();

        // The third piece is refused: the meeting fails, nothing is kept as the channel's answer.
        let refused = transcript::heard(&dir, Channel::App, &deepgram, None).await;
        assert!(matches!(refused, Err(PortError::Failed(_))), "{refused:?}");
        assert!(!transcript::cache(&dir, Channel::App).exists());

        // Retry: only the refused piece goes again.
        let app = transcript::heard(&dir, Channel::App, &deepgram, None)
            .await
            .unwrap();
        let mic = transcript::heard(&dir, Channel::Mic, &deepgram, None)
            .await
            .unwrap();
        let pieces = [25, 25, 10].map(|minutes| (minutes * MINUTE) as u64);
        let sent = deepgram.0.lock().unwrap().clone();
        assert_eq!(
            sent,
            [
                (true, pieces[0]),
                (true, pieces[1]),
                (true, pieces[2]),
                (true, pieces[2]),
                (false, pieces[0]),
                (false, pieces[1]),
                (false, pieces[2]),
            ]
        );

        // Each piece's lines at its offset in the meeting; each piece's voices are new ones.
        let at = |u: &Utterance| (u.start_ms, u.end_ms, u.speaker);
        assert_eq!(
            app.iter().map(at).collect::<Vec<_>>(),
            [
                (1_000, 1_500, Some(0)),
                (2_000, 2_500, Some(1)),
                (1_501_000, 1_501_500, Some(2)),
                (1_502_000, 1_502_500, Some(3)),
                (3_001_000, 3_001_500, Some(4)),
                (3_002_000, 3_002_500, Some(5)),
            ]
        );
        // Both channels transcribed; the mic stays the user's one voice.
        assert_eq!(
            mic.iter().map(at).collect::<Vec<_>>(),
            [
                (3_000, 3_500, None),
                (1_503_000, 1_503_500, None),
                (3_003_000, 3_003_500, None),
            ]
        );
        // Nothing of the pieces is left behind once the channels are answered.
        let left: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .filter(|name| name.contains("upload"))
            .collect();
        assert!(left.is_empty(), "{left:?}");
        std::fs::remove_dir_all(dir).unwrap();
    });
}
