// The recorder's pickers: their values and what they stand for. "The others" is `all` or a program's
// process id; "me" is `none`, `default` or a microphone's id.
import type { Mic, Microphone, Others, RecordingDefaults, Source } from "../api/meetings";

export const ALL = "all";
export const NO_MIC = "none";
export const DEFAULT_MIC = "default";

export const othersValue = (others: Others) => (others.kind === "all" ? ALL : String(others.process_id));

export const micValue = (mic: Mic | null) => (mic === null ? NO_MIC : (mic.id ?? DEFAULT_MIC));

/** As Meeting Transcriber's picker names a program: "Google Chrome · Standup". */
export const sourceLabel = (source: Source) => (source.window ? `${source.title} · ${source.window}` : source.title);

export function othersOf(value: string, sources: Source[]): Others | null {
  if (value === ALL) return { kind: "all" };
  const source = sources.find((s) => String(s.process_id) === value);
  return source ? { kind: "program", ...source } : null;
}

/** A device no longer there falls back to the default microphone. */
export function micOf(value: string, mics: Microphone[]): Mic | null {
  if (value === NO_MIC) return null;
  const device = mics.find((m) => m.id === value && !m.default);
  return device ? { id: device.id, name: device.name } : { id: null, name: mics.find((m) => m.default)?.name ?? "" };
}

/** As Meeting Transcriber: the remembered program when exactly one of its windows is open, else all audio. */
export function rememberedOthers(defaults: RecordingDefaults | null, sources: Source[]): string {
  const name = defaults?.program?.toLowerCase();
  const open = sources.filter((s) => s.name.toLowerCase() === name);
  return open.length === 1 ? String(open[0].process_id) : ALL;
}

export function rememberedMic(defaults: RecordingDefaults | null): string {
  const mic = defaults?.mic;
  if (mic?.kind === "none") return NO_MIC;
  return mic?.kind === "device" ? mic.id : DEFAULT_MIC;
}

/** The defaults Settings › Meetings saves from its pickers. */
export function toDefaults(program: string | null, mic: string, mics: Microphone[]) {
  const chosen = micOf(mic, mics);
  const defaults: RecordingDefaults = {
    program,
    mic: chosen === null ? { kind: "none" } : chosen.id ? { kind: "device", id: chosen.id, name: chosen.name } : { kind: "default" },
  };
  return defaults;
}
