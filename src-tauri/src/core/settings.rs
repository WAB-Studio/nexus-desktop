//! The person's settings (RF-40): saved as JSON in the config folder and applied at every start.
//! Nothing secret goes here (RNF-05); start with Windows is kept by the OS, not in this file.

use std::collections::BTreeMap;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::notifications::NotificationSettings;
use super::registry::ModuleRegistry;
use super::zoom;

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    #[default]
    System,
    Es,
    En,
}

/// RF-50: Nexus's light or dark look; `System` follows Windows.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

/// Every field is optional in the file, so a setting added later starts at its default.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    /// Only the modules the person switched; the rest keep `enabled_by_default`.
    pub modules: BTreeMap<String, bool>,
    /// The apps' order in the sidebar and every app list; empty: the default order.
    pub module_order: Vec<String>,
    /// `None`: the bar's default shortcut.
    pub shortcut: Option<String>,
    pub language: Language,
    /// A `#rrggbb` color; `None` keeps the default sage.
    pub accent: Option<String>,
    pub theme: Theme,
    /// A family, as Claude Code's alias (`opus`); `None`: the interpreter's default model.
    pub claude_model: Option<String>,
    /// Nexus keeps Claude Code up to date; `None` is on.
    pub claude_auto_update: Option<bool>,
    /// `None`: dictation's default Whisper model.
    pub whisper_model: Option<String>,
    /// Its download doesn't start by itself before this (Unix s): a day after it failed, never after it was cancelled.
    pub whisper_retry: Option<u64>,
    /// RF-58: dictation on the GPU pack, once downloaded.
    pub whisper_gpu: bool,
    /// RF-35: studyAid speaks with Piper though this PC has Qwen.
    pub studyaid_piper: bool,
    /// Qwen may take all of this PC's processor.
    pub studyaid_qwen_full: bool,
    /// "Hey Nexus" (RF-56): off until the person switches it on.
    pub wake_word: bool,
    /// "Learn my voice" (RF-55); `None` is on.
    pub wake_learn: Option<bool>,
    /// RF-57: the bar grabs the screen for Claude's `capture_screen`; `None` is on.
    pub wake_screenshot: Option<bool>,
    pub meetings: MeetingsSettings,
    /// RF-28: a recording's notification while the main window is minimized or closed; `None` is on.
    pub meeting_notification: Option<bool>,
    /// RF-47: the notification kinds switched off and the tray's mute.
    pub notifications: NotificationSettings,
    pub study: StudySettings,
    pub break_notice: BreakNotice,
    /// RF-40: start with Windows was registered once by an installed build, or chosen by the person; until then
    /// the installed app registers it, even when a settings file came from an earlier or development build.
    pub autostart_decided: bool,
    /// RNF-14: the last version Nexus updated to, or tried to: it does it by itself once.
    pub update_tried: Option<String>,
    pub focus: FocusSettings,
    /// RF-63: each app's website zoom in percent; an app not here is at 100 %.
    pub web_zoom: BTreeMap<String, u32>,
    /// RF-64: the privacy policy accepted; `None` until the first-run screen's Accept.
    pub consent: Option<super::consent::Consent>,
    /// RF-66: the backup to the person's Google Drive.
    pub backup: BackupSettings,
}

/// RF-66: never the phrase or the private key, only the public key the copies are encrypted to.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct BackupSettings {
    /// `age1…`; `None` while the backup is off.
    pub public_key: Option<String>,
    /// Meeting audio goes too.
    pub audio: bool,
    /// ISO instant of the last good run.
    pub last: Option<String>,
    /// Bytes the copies and the audio take in Drive after it.
    pub size: Option<u64>,
}

/// Focus mode (RF-59): on or off, and what it blocks while on.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct FocusSettings {
    pub on: bool,
    /// What counts as a game: a piece of a folder path (with a `\`) or an executable's file name.
    pub games: Vec<String>,
    /// Domains blocked with their subdomains.
    pub sites: Vec<String>,
}

impl Default for FocusSettings {
    fn default() -> Self {
        let own = |list: &[&str]| list.iter().map(|s| s.to_string()).collect();
        Self {
            on: false,
            games: own(&[
                r"\steamapps\common\",
                r"\Epic Games\",
                r"\Riot Games\",
                r"\Battle.net\",
                r"\EA Games\",
                r"\Electronic Arts\",
                r"\Ubisoft Game Launcher\",
                r"\XboxGames\",
                "steam.exe",
                "EpicGamesLauncher.exe",
                "RiotClientServices.exe",
                "Battle.net.exe",
            ]),
            // YouTube stays out: the person listens to music on it.
            sites: own(&[
                "tiktok.com",
                "instagram.com",
                "x.com",
                "reddit.com",
                "twitch.tv",
                "facebook.com",
            ]),
        }
    }
}

/// RF-60: the study reminder, by studyAid's goals or, with `goals` off, after days without a session.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct StudySettings {
    pub reminder: bool,
    pub goals: bool,
}

impl Default for StudySettings {
    fn default() -> Self {
        Self {
            reminder: true,
            goals: true,
        }
    }
}

/// RF-34: the capybara that says on this screen that a break of studyAid's ended, and the hours it may come in: from
/// `from` until `to`, which may be the next day's; the same hour twice is the whole day.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct BreakNotice {
    pub on: bool,
    pub from: u32,
    pub to: u32,
}

impl Default for BreakNotice {
    fn default() -> Self {
        Self {
            on: true,
            from: 7,
            to: 18,
        }
    }
}

/// Meetings settings, as Meeting Transcriber's settings pages.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct MeetingsSettings {
    /// Deepgram's language for a meeting recorded without one chosen (`es`, `en`); `None` mixes them.
    pub language: Option<String>,
    /// `None`: the summaries' default model.
    pub summary_model: Option<String>,
    pub summary_effort: Effort,
    pub after_meeting: AfterMeeting,
    /// MT's "Suggest labels": the summary also puts the labels Claude finds on the meeting.
    pub suggest_labels: bool,
    /// RF-44: a short chime when someone in a meeting asks me something.
    pub question_chime: bool,
    /// RF-32's switch: `false` writes no note in Nodex and queues none; meetings ended meanwhile are never sent.
    pub sync_nodex: bool,
}

impl Default for MeetingsSettings {
    fn default() -> Self {
        Self {
            language: None,
            summary_model: None,
            summary_effort: Effort::default(),
            after_meeting: AfterMeeting::default(),
            suggest_labels: true,
            question_chime: true,
            sync_nodex: true,
        }
    }
}

/// RF-30: what happens when a meeting ends.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AfterMeeting {
    /// Transcribe and summarise it.
    #[default]
    Automatic,
    /// MT's "Transcribe only": no summary and no note, so no Claude spend; "Summarise again" makes one later.
    TranscribeOnly,
    /// Wait until the person approves Deepgram's estimated cost.
    Ask,
    /// MT's "Do nothing": the recording waits, unpaid, until the person processes it from the meeting.
    Nothing,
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
    /// One that exists but can't be read now (an antivirus holding it) isn't a first start: that would save the
    /// defaults over it and turn start with Windows back on.
    pub fn load(path: &Path) -> Option<Self> {
        let text = match std::fs::read_to_string(path) {
            Ok(text) => text,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return None,
            Err(e) => {
                log::warn!("settings file not read, using the defaults: {e}");
                return Some(Self::default());
            }
        };
        Some(serde_json::from_str(&text).unwrap_or_else(|e| {
            log::warn!("settings file unreadable, keeping the settings that still read: {e}");
            Self::lenient(&text)
        }))
    }

    /// Each setting of `text` that reads on its own, the defaults for the rest: one bad value (an older or newer
    /// version's, a hand edit) doesn't reset the modules and the shortcut with it.
    fn lenient(text: &str) -> Self {
        let Ok(serde_json::Value::Object(fields)) = serde_json::from_str(text) else {
            return Self::default();
        };
        let mut settings = Self::default();
        for (name, value) in fields {
            let Ok(mut trial) = serde_json::to_value(&settings) else {
                break;
            };
            trial[name.as_str()] = value;
            if let Ok(read) = serde_json::from_value(trial) {
                settings = read;
            }
        }
        settings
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

    /// RF-63: on the grid, whatever a hand edit left in the file.
    pub fn zoom_of(&self, module: &str) -> u32 {
        self.web_zoom
            .get(module)
            .map_or(zoom::DEFAULT, |&percent| zoom::clamp(f64::from(percent)))
    }

    pub fn set_web_zoom(&mut self, module: &str, percent: u32) {
        match zoom::clamp(f64::from(percent)) {
            zoom::DEFAULT => self.web_zoom.remove(module),
            percent => self.web_zoom.insert(module.to_string(), percent),
        };
    }

    /// A module that no longer exists is skipped; a new one goes after the saved order.
    pub fn apply_modules(&self, registry: &mut ModuleRegistry) {
        for (id, enabled) in &self.modules {
            // A module that no longer exists is refused, and skipped as the doc says.
            let _ = registry.set_enabled(id, *enabled);
        }
        registry.set_order(self.module_order.clone());
    }
}
