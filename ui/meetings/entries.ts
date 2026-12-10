// The meeting list's model: what the core still follows (processing, cut short) and what is processed.
import type { CurrentMeeting, MeetingApp, PastMeeting, Turn } from "../api/meetings";

export type Entry =
  | { kind: "past"; id: string; meeting: PastMeeting }
  | { kind: "current"; id: string; meeting: CurrentMeeting };

/** Processing and cut-short meetings first, then the processed ones, newest first. */
export function entries(now: CurrentMeeting[], past: PastMeeting[]): Entry[] {
  // A recording shows in the list too, as Meeting Transcriber's does.
  const current = now.filter((m) => m.stage.kind !== "asking");
  const ids = new Set(current.map((m) => m.id));
  return [
    ...current.map((meeting): Entry => ({ kind: "current", id: meeting.id, meeting })),
    ...past.filter((m) => !ids.has(m.id)).map((meeting): Entry => ({ kind: "past", id: meeting.id, meeting })),
  ];
}

/** Every label used, sorted. */
export const allTags = (past: PastMeeting[]) => [...new Set(past.flatMap((m) => m.labels))].sort();

/**
 * Each word of `query` must match, ignoring case: a `#tag` word keeps meetings with that tag or one nested under it
 * (`#work` keeps `work/nexus`); any other word looks in the title, summary, app and what it was recorded from.
 */
export function matches(entry: Entry, query: string, appName: (app: MeetingApp) => string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const { meeting } = entry;
  const tags = entry.kind === "past" ? entry.meeting.labels.map((tag) => tag.toLowerCase()) : [];
  const text = [
    meeting.title,
    appName(meeting.app),
    entry.kind === "past" ? `${entry.meeting.summary ?? ""} ${entry.meeting.context}` : "",
  ]
    .join(" ")
    .toLowerCase();
  return words.every((word) => {
    if (!word.startsWith("#")) return text.includes(word);
    const tag = word.slice(1);
    return tags.some((t) => t === tag || t.startsWith(`${tag}/`));
  });
}

/** Adds `#tag` to the query, or takes it out if it is there. */
export function toggleTag(query: string, tag: string): string {
  const word = `#${tag}`;
  const words = query.split(/\s+/).filter(Boolean);
  const kept = words.filter((w) => w.toLowerCase() !== word.toLowerCase());
  return (kept.length === words.length ? [...words, word] : kept).join(" ");
}

/** One transcript line as the views show it; `speaker` is the voice label (`ch0:speaker_1`, `ch1:speaker_0`). */
export type Line = { ordinal: number; at: string; ms: number; speaker: string; text: string; doubtful: boolean };

/** `mm:ss`, or `h:mm:ss` from an hour on. */
const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
};

export const toLines = (turns: Turn[]): Line[] =>
  turns.map((turn) => ({
    ordinal: turn.ordinal,
    at: clock(turn.start_ms),
    ms: turn.start_ms,
    speaker: turn.speaker_label,
    text: turn.text,
    doubtful: turn.confidence === 0,
  }));
