//! The person's settings (RF-40): saved as JSON in the config folder and applied at every start.
//! Nothing secret goes here (RNF-05); start with Windows is kept by the OS, not in this file.

use std::collections::BTreeMap;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::registry::ModuleRegistry;

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    #[default]
    System,
    Es,
    En,
}

/// Every field is optional in the file, so a setting added later starts at its default.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    /// Only the modules the person switched; the rest keep `enabled_by_default`.
    pub modules: BTreeMap<String, bool>,
    /// `None`: the bar's default shortcut.
    pub shortcut: Option<String>,
    pub language: Language,
    /// A `#rrggbb` color; `None` follows the Windows accent.
    pub accent: Option<String>,
    /// `None`: the interpreter's default model.
    pub claude_model: Option<String>,
    /// `None`: dictation's default Whisper model.
    pub whisper_model: Option<String>,
    pub meetings: MeetingsSettings,
}

/// Settings › Meetings, as Meeting Transcriber's settings pages.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct MeetingsSettings {
    /// Deepgram's language for a meeting recorded without one chosen (`es`, `en`); `None` mixes them.
    pub language: Option<String>,
    /// `None`: the summaries' default model.
    pub summary_model: Option<String>,
    pub summary_effort: Effort,
    pub after_meeting: AfterMeeting,
}

/// RF-30: what happens when a meeting ends.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AfterMeeting {
    /// Transcribe and summarise it.
    #[default]
    Automatic,
    /// Wait until the person approves Deepgram's estimated cost.
    Ask,
}

/// How hard Claude thinks over a meeting's summary.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Effort {
    #[default]
    High,
    Medium,
    Low,
}

impl Effort {
    pub fn as_str(self) -> &'static str {
        match self {
            Effort::High => "high",
            Effort::Medium => "medium",
            Effort::Low => "low",
        }
    }
}

impl Settings {
    /// `None` when the file doesn't exist yet: the first start. A broken file is logged and replaced by the defaults.
    pub fn load(path: &Path) -> Option<Self> {
        let text = std::fs::read_to_string(path).ok()?;
        Some(serde_json::from_str(&text).unwrap_or_else(|e| {
            log::warn!("settings file unreadable, using the defaults: {e}");
            Self::default()
        }))
    }

    /// Through a temp file and a rename, so a crash never leaves half a file.
    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let temp = path.with_extension("tmp");
        let json = serde_json::to_string_pretty(self).expect("settings always serialize");
        std::fs::write(&temp, json)?;
        std::fs::rename(temp, path)
    }

    /// A module that no longer exists is skipped.
    pub fn apply_modules(&self, registry: &mut ModuleRegistry) {
        for (id, enabled) in &self.modules {
            let _ = registry.set_enabled(id, *enabled);
        }
    }
}
