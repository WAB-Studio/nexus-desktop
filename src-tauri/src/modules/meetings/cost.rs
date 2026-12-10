//! What Deepgram charges for a meeting's final transcription (RF-30), shown before paying when the person
//! asked to be asked, and on Settings › Meetings › Deepgram.

/// Deepgram's pay-as-you-go price for pre-recorded Nova-3, per minute of audio, in millionths of a
/// dollar: one language, and `multi` (Spanish and English mixed).
const MONOLINGUAL: u64 = 4_300;
const MULTILINGUAL: u64 = 5_200;
/// Both channels are sent, the others' and the microphone (RF-28).
const CHANNELS: u64 = 2;

/// Estimated cost in millionths of a dollar; `language` `None` is `multi`. Started minutes count whole.
pub fn estimate_micros(duration_ms: u64, language: Option<&str>) -> u64 {
    let per_minute = match language {
        Some("multi") | None => MULTILINGUAL,
        Some(_) => MONOLINGUAL,
    };
    duration_ms.div_ceil(60_000) * per_minute * CHANNELS
}
