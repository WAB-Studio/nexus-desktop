// Settings commands (RF-40 to RF-43, RNF-14). Types mirror `commands/settings.rs`, `commands/data.rs` and `updater.rs`.
import { invoke } from "./invoke";
import { listen } from "@tauri-apps/api/event";

export type Language = "system" | "es" | "en";
export type Theme = "system" | "light" | "dark";

export interface Settings {
  shortcut: string;
  language: Language;
  /** `#rrggbb`; `null` keeps the default sage. */
  accent: string | null;
  theme: Theme;
  /** A family, by Claude Code's alias: `opus`. */
  claudeModel: string;
  claudeAutoUpdate: boolean;
  whisperModel: string;
  /** The person chose it: until then, with none on this PC, Nexus asks which one to install. */
  whisperAsks: boolean;
  /** Each dictation model with its download size and whether it is on this PC already. */
  whisperModels: { name: string; sizeMb: number; downloaded: boolean }[];
  /** RF-56: "Hey Nexus" listens on the microphone; off by default. */
  wakeWord: boolean;
  /** RF-55: what Hey Nexus hears and the person keeps or cancels teaches it their voice; on by default. */
  wakeLearn: boolean;
  wakeScreenshot: boolean;
  autostart: boolean;
  version: string;
  /** RF-60: the study reminder, by studyAid's goals or, with `goals` off, after days without a session. */
  study: { reminder: boolean; goals: boolean };
}

export interface Appearance {
  language: "es" | "en";
  /** The custom accent, or `null`. */
  accent: string | null;
}

export interface RulesFile {
  module: string;
  file: string;
}

export const settings = () => invoke<Settings>("settings");
export const appearance = () => invoke<Appearance>("appearance");
export const onAppearanceChanged = (handler: (appearance: Appearance) => void) =>
  listen<Appearance>("appearance-changed", (event) => handler(event.payload));

export const setModuleEnabled = (id: string, enabled: boolean) =>
  invoke<void>("set_module_enabled", { id, enabled });
export const setBarShortcut = (accelerator: string) => invoke<void>("set_bar_shortcut", { accelerator });
export const setLanguage = (language: Language) => invoke<void>("set_language", { language });
export const setAccent = (accent: string | null) => invoke<void>("set_accent", { accent });
/** RF-50: the core themes every window; their CSS follows `prefers-color-scheme`. */
export const setTheme = (theme: Theme) => invoke<void>("set_theme", { theme });
export const setClaudeModel = (model: string) => invoke<void>("set_claude_model", { model });
export const setClaudeAutoUpdate = (enabled: boolean) => invoke<void>("set_claude_auto_update", { enabled });
export const setWhisperModel = (model: string) => invoke<void>("set_whisper_model", { model });
export const setWakeWord = (enabled: boolean) => invoke<void>("set_wake_word", { enabled });
export const setWakeLearn = (enabled: boolean) => invoke<void>("set_wake_learn", { enabled });
export const setWakeScreenshot = (enabled: boolean) => invoke<void>("set_wake_screenshot", { enabled });
export const setAutostart = (enabled: boolean) => invoke<void>("set_autostart", { enabled });
export const setStudyReminder = (enabled: boolean, goals: boolean) =>
  invoke<void>("set_study_reminder", { enabled, goals });

/** RF-60: this week in studyAid; `progress` null when it plans nothing. Mirrors `studyaid::goals::Summary`. */
export interface StudyGoals {
  progress: { done: number; target: number; hours: boolean } | null;
  pending: number;
  reviews: number;
}

/** Null before studyAid was ever read. */
export const studyGoals = () => invoke<StudyGoals | null>("study_goals");

export const rulesFiles = () => invoke<RulesFile[]>("rules_files");
export const readRulesFile = (file: RulesFile) => invoke<string>("read_rules_file", { ...file });
export const writeRulesFile = (file: RulesFile, text: string) => invoke<void>("write_rules_file", { ...file, text });
/** The text the module ships with. */
export const defaultRulesFile = (file: RulesFile) => invoke<string>("default_rules_file", { ...file });
export const openLog = () => invoke<void>("open_log");

/** Bytes. */
export const databaseSize = () => invoke<number>("database_size");
/** `from` and `to` in Unix ms, both included. `false` if the save dialog was closed. */
export const exportData = (from: number, to: number) => invoke<boolean>("export_data", { from, to });
/** How many commands were deleted. */
export const deleteData = (from: number, to: number) => invoke<number>("delete_data", { from, to });

/** The newer version (or `null`), and why the last try to have it failed: `failed` or `disk_full`. */
export interface UpdateCheck {
  version: string | null;
  failure: { code: string } | null;
}
export const checkUpdate = () => invoke<UpdateCheck>("check_update");
export const installUpdate = () => invoke<void>("install_update");
/** The version already downloaded, which only waits for Nexus to close. */
export const updateReady = () => invoke<string | null>("update_ready");
export const onUpdateReady = (handler: (version: string) => void) =>
  listen<string>("update-ready", (event) => handler(event.payload));

/** The PC's Claude Code (RF-40). Mirrors `claude_code::ClaudeCode`. */
export interface ClaudeCode {
  version: string | null;
  /** The four families, each with the version it means today, if Claude Code says it. */
  models: { family: string; version: string | null }[];
  updating: boolean;
  /** The last update didn't work. */
  failed: boolean;
}
/** What is known now; it is read again meanwhile, and the event says it. */
export const claudeCode = () => invoke<ClaudeCode>("claude_code");
export const onClaudeCodeChanged = (handler: (code: ClaudeCode) => void) =>
  listen<ClaudeCode>("claude-code-changed", (event) => handler(event.payload));
export const updateClaudeCode = () => invoke<void>("update_claude_code");
