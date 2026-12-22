//! RF-64: the one-time privacy screen. Nothing is tracked or read until the person accepts the policy; a newer
//! `POLICY_VERSION` asks again.

use serde::{Deserialize, Serialize};

use super::settings::Settings;

/// Raised whenever the policy text says something new about what is collected or sent.
/// 2: the backup to the person's Google Drive (RF-66).
/// 3: studyAid's server (RF-34), Hugging Face and Tailscale; the bar's dictation through Deepgram (RF-06).
pub const POLICY_VERSION: u32 = 3;

/// The policy version the person accepted and when (RFC 3339).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Consent {
    pub version: u32,
    pub accepted_at: String,
}

/// The current policy is accepted.
pub fn accepted(settings: &Settings) -> bool {
    settings
        .consent
        .as_ref()
        .is_some_and(|c| c.version >= POLICY_VERSION)
}
