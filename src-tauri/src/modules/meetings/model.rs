//! What the meetings store keeps, in Meeting Transcriber's terms (its corpus tables, mirrored in
//! `adapters/meeting_store/schema.sql`): a meeting, its turns as Deepgram heard them, the runs that
//! transcribed and summarised it, the summary with its cited decisions, actions and open questions,
//! its labels and who each voice is.

use std::collections::BTreeMap;
use std::sync::LazyLock;

use regex::{Captures, Regex};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::i18n::text_in;

/// The others' channel (the meeting app) and the microphone, as Deepgram numbers them in MT.
pub const OTHERS: u8 = 0;
pub const MIC: u8 = 1;
/// The user's voice: the microphone channel has only one.
pub const ME: &str = "ch1:speaker_0";

/// A voice in MT's form: `ch0:speaker_2`.
pub fn speaker_label(channel: u8, speaker: u32) -> String {
    format!("ch{channel}:speaker_{speaker}")
}

/// A voice's label anywhere in a text, with its voice's number.
static LABEL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"ch\d+:speaker_(\d+)").expect("valid pattern"));

/// A voice as the app names it (the UI's `useSpeaker`): the name "Who is who" gave it, else "Me" or "Speaker N".
pub fn voice_name(voices: &BTreeMap<String, String>, label: &str, spanish: bool) -> String {
    if let Some(name) = voices.get(label) {
        return name.clone();
    }
    if label == ME {
        return text_in(spanish, "meetings.detail.me");
    }
    let number = LABEL
        .captures(label)
        .filter(|c| c[0].len() == label.len())
        .and_then(|c| c[1].parse::<u32>().ok());
    match number {
        Some(n) => text_in(spanish, "meetings.detail.speaker")
            .replace("{{n}}", &n.saturating_add(1).to_string()),
        None => label.to_owned(),
    }
}

/// Claude's summary and statements name voices by their labels: each one as the app names it (the UI's `WithVoices`).
pub fn with_voice_names(text: &str, voices: &BTreeMap<String, String>, spanish: bool) -> String {
    LABEL
        .replace_all(text, |c: &Captures| voice_name(voices, &c[0], spanish))
        .into_owned()
}

/// A recording that just started.
#[derive(Debug, Clone)]
pub struct NewMeeting {
    pub id: Uuid,
    pub started_at_ms: u64,
    /// Deepgram's language: `es`, `en` or `multi`.
    pub language: String,
    /// What it was recorded from: "Zoom · Weekly sync".
    pub context: String,
}

/// One turn of the transcript (`utterances`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Turn {
    pub ordinal: u32,
    pub channel: Option<u8>,
    pub speaker_label: String,
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
    /// RF-29: `Some(0.0)` marks a microphone line maybe said in another meeting held at the same time.
    pub confidence: Option<f64>,
}

/// A file of the meeting kept on disk (`artifacts`), relative to the app data folder: `meetings/<id>/<file>`.
#[derive(Debug, Clone, PartialEq)]
pub struct Artifact {
    /// `audio`, `deepgram_response` or `manifest` (MT's source kinds).
    pub kind: String,
    pub relative_path: String,
    pub byte_size: u64,
    pub sha256: String,
}

/// The final transcription (`transcription_runs`, `utterances`, its `artifacts`).
#[derive(Debug, Clone)]
pub struct Transcription {
    pub language: String,
    pub model: String,
    /// Of the audio sent, all channels together.
    pub audio_sha256: String,
    pub artifacts: Vec<Artifact>,
    pub turns: Vec<Turn>,
}

/// Where an item was said: the turn it cites, as MT's extraction gives it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Evidence {
    pub utterance_ordinal: u32,
    pub start_ms: u64,
    pub end_ms: u64,
    pub speaker_label: String,
    pub quoted_text: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Decision {
    pub statement: String,
    pub evidence: Evidence,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Action {
    pub statement: String,
    /// `YYYY-MM-DD`, or none said.
    pub due_date: Option<String>,
    pub evidence: Evidence,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Question {
    pub question: String,
    pub evidence: Evidence,
}

/// Claude's answer, in the shape of MT's extraction (schema_version 1), plus the project labels.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Extraction {
    #[serde(rename = "abstract")]
    pub abstract_text: String,
    pub title: Option<String>,
    pub summary: String,
    pub decisions: Vec<Decision>,
    pub actions: Vec<Action>,
    pub open_questions: Vec<Question>,
    /// Project paths (`acme/campaign`): MT's labels tree.
    #[serde(default)]
    pub labels: Vec<String>,
}

/// How an extraction was made (`extraction_runs`).
#[derive(Debug, Clone)]
pub struct ExtractionRun {
    pub model: Option<String>,
    pub prompt_version: &'static str,
    /// SHA-256 of what was sent.
    pub input_hash: String,
    /// What was mended in Claude's answer instead of refusing it, as MT would have.
    pub mended: Vec<Mend>,
}

/// MT refuses a whole summary for one bad citation; Nexus mends it (D5): `count` items of `condition`
/// (`no_such_turn`: left out; `not_the_turn_cited`: times and voice taken from the turn; `quote_not_in_the_turn`:
/// the turn's own words quoted).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Mend {
    pub condition: String,
    pub count: u32,
}

/// A meeting as the list shows it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Listed {
    pub id: Uuid,
    pub title: Option<String>,
    /// What it was recorded from (`NewMeeting::context`).
    pub context: String,
    pub started_at_ms: u64,
    pub duration_ms: Option<u64>,
    pub language: String,
    pub archived: bool,
    pub audio_removed: bool,
    /// The latest summary's abstract; `None` until summarised.
    #[serde(rename = "abstract")]
    pub abstract_text: Option<String>,
    /// Label paths (`techsed/corresur`).
    pub labels: Vec<String>,
    /// Type names (`Demo`), by name.
    pub types: Vec<String>,
}

/// One run's provider, model and when it finished.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Run {
    pub provider: String,
    pub model: Option<String>,
    pub at_ms: u64,
}

/// Everything the meeting detail shows.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Detail {
    #[serde(flatten)]
    pub listed: Listed,
    pub summary: Option<String>,
    pub decisions: Vec<Decision>,
    pub actions: Vec<Action>,
    pub open_questions: Vec<Question>,
    /// Voice label → the person's name (`speaker_assignments`).
    pub voices: BTreeMap<String, String>,
    pub transcribed: Option<Run>,
    pub summarised: Option<Run>,
    /// One per item of `actions`, in the same order.
    pub action_progress: Vec<ActionProgress>,
    /// Every accepted summary, newest first; one is `shown`.
    pub summaries: Vec<SummaryVersion>,
    pub refusal: Option<Refusal>,
    /// What was mended in the summary shown instead of refusing it.
    pub mended: Vec<Mend>,
    /// MT's rule: a half may be deleted only while the other one stays.
    pub removable: Removable,
}

/// Words any Spanish or English prose is full of: enough to tell which of the app's two languages a summary is in.
const SPANISH_WORDS: &[&str] = &[
    "el", "la", "los", "las", "de", "del", "que", "y", "en", "se", "por", "con", "una", "para",
    "yo",
];
const ENGLISH_WORDS: &[&str] = &[
    "the", "and", "of", "to", "in", "that", "is", "was", "for", "with", "on", "i",
];

impl Detail {
    /// The language Claude wrote the summary in (the prompt's "the language the meeting was held in", which the
    /// meeting's audio language doesn't always match): its voices are named in it. `None` with nothing to tell by.
    pub fn summary_in_spanish(&self) -> Option<bool> {
        let text = self.summary.as_deref()?.to_lowercase();
        let (mut spanish, mut english) = (0u32, 0u32);
        for word in text.split(|c: char| !c.is_alphabetic()) {
            spanish += u32::from(SPANISH_WORDS.contains(&word));
            english += u32::from(ENGLISH_WORDS.contains(&word));
        }
        (spanish != english).then_some(spanish > english)
    }
}

/// What became of an action item (MT's `ActionItemState`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActionState {
    #[default]
    Open,
    Done,
    Dropped,
}

/// An action item's state and owner (`action_item_progress`), by its `ordinal` in the run.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ActionProgress {
    pub ordinal: u32,
    pub state: ActionState,
    /// The person's name.
    pub owner: Option<String>,
}

/// What the person sets on an action item; an empty owner or date clears it.
#[derive(Debug, Clone, Deserialize)]
pub struct ActionChange {
    pub state: ActionState,
    pub owner: Option<String>,
    /// `YYYY-MM-DD`.
    pub due_date: Option<String>,
}

/// The newest summary was refused (MT's `ExtractionRefusal`): `condition` is MT's wire name
/// (`not_the_schema`, `no_such_turn`…); `last`: an earlier summary is still shown.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Refusal {
    pub condition: String,
    pub last: bool,
}

/// One accepted summary of the meeting (MT's `SummaryVersion`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SummaryVersion {
    pub run: Uuid,
    /// The model, else the provider.
    pub written_by: String,
    pub accepted_at_ms: u64,
    pub shown: bool,
}

/// Which half of the meeting may be deleted now.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Removable {
    pub audio: bool,
    pub transcript: bool,
}

/// A transcript line that matched a search.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Hit {
    pub id: Uuid,
    pub title: Option<String>,
    pub lines: Vec<String>,
}
