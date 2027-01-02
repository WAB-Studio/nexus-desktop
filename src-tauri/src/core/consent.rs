//! RF-64: the one-time privacy screen. Nothing is tracked or read until the person accepts the policy; a newer
//! `POLICY_VERSION` asks again.

use serde::{Deserialize, Serialize};

use super::settings::Settings;

/// Raised whenever the policy text says something new about what is collected or sent.
/// 2: the backup to the person's Google Drive (RF-66).
/// 3: studyAid's server (RF-34), Hugging Face and Tailscale; the bar's dictation through Deepgram (RF-06).
/// 4: studyAid's public profile and published paths, seen by its other students (RF-34).
/// 5: studyAid keeps the earlier conversations with the course designer and what it writes over (RF-34).
/// 6: what a profile shows of the topics mastered, who is studying now, and the capybara's name (RF-34).
/// 7: studyAid's one community, entered once, where what is mastered and the paths show by themselves (RF-34).
/// 8: the week, which the others in the community see once its student shows it (RF-34).
/// 9: studyAid knows each of the student's computers, and whose Claude it has, by a hash of its email (RF-34).
pub const POLICY_VERSION: u32 = 9;

/// The first policy a new Nexus asks which speech model to install with (`dictation::asks_for_model`).
const ASKS_FOR_MODEL: u32 = 3;

/// The policy version the person accepted and when (RFC 3339).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Consent {
    pub version: u32,
    pub accepted_at: String,
    /// The first version they accepted on this PC; 0: one before 3.
    #[serde(default)]
    pub first: u32,
}

/// Nexus was new on this PC when it began to ask for a speech model.
pub fn new_here(settings: &Settings) -> bool {
    let consent = settings.consent.as_ref();
    consent.is_some_and(|c| c.first >= ASKS_FOR_MODEL)
}

/// The current policy is accepted.
pub fn accepted(settings: &Settings) -> bool {
    settings
        .consent
        .as_ref()
        .is_some_and(|c| c.version >= POLICY_VERSION)
}
