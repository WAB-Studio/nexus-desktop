// The meeting list's model: what the core still follows (processing, cut short) and what is processed.
import type { TFunction } from "i18next";
import type { CurrentMeeting, MeetingApp, PastMeeting, Turn } from "../api/meetings";
import { stamp } from "./live";

export type Entry =
  | { kind: "past"; id: string; meeting: PastMeeting }
  | { kind: "current"; id: string; meeting: CurrentMeeting };

/** Every meeting, recording, processing, cut short or processed, newest first. */
export function entries(now: CurrentMeeting[], past: PastMeeting[]): Entry[] {
  // A recording shows in the list too, as Meeting Transcriber's does.
  const current = now.filter((m) => m.stage.kind !== "asking");
  const ids = new Set(current.map((m) => m.id));
  const all = [
    ...current.map((meeting): Entry => ({ kind: "current", id: meeting.id, meeting })),
    ...past.filter((m) => !ids.has(m.id)).map((meeting): Entry => ({ kind: "past", id: meeting.id, meeting })),
  ];
  return all.sort((a, b) => (startOf(b) ?? 0) - (startOf(a) ?? 0));
}

/** When it started, as far as known. */
export function startOf(entry: Entry): number | null {
  if (entry.kind === "past") return entry.meeting.started_at_ms;
  const { stage } = entry.meeting;
  return stage.kind === "asking" ? null : stage.started_at_ms;
}

/**
 * What a meeting is called: its own title once it has one (the summary's or a rename); before that its call app's
 * name, or "Meeting <when>" for one recorded by hand from all audio. Never a window's or a tab's title.
 */
export function titleOf(entry: Entry, t: TFunction, startedMs: number | null): string {
  if (entry.kind === "past" && entry.meeting.title) return entry.meeting.title;
  const { app } = entry.meeting;
  if (app !== "other") return t(`meetings.apps.${app}`);
  return startedMs ? t("meetings.untitled", { when: stamp(startedMs) }) : t("meetings.apps.other");
}

/** Every label and type used, labels first, each sorted. */
export const allTags = (past: PastMeeting[]) => [
  ...[...new Set(past.flatMap((m) => m.labels))].sort(),
  ...[...new Set(past.flatMap((m) => m.types))].sort(),
];

/** Who spoke in a meeting, as named in "Who is who". */
export const peopleIn = (meeting: PastMeeting) => [...new Set(Object.values(meeting.voices))];

/**
 * Each word of `query` must match, ignoring case: a `#tag` word keeps meetings with that label or one nested under
 * it (`#work` keeps `work/nexus`), or with that type (`#demo`); any other word looks in the title, summary, app,
 * what it was recorded from, its labels, types and the people who spoke.
 */
export function matches(entry: Entry, query: string, appName: (app: MeetingApp) => string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const { meeting } = entry;
  const past = entry.kind === "past" ? entry.meeting : null;
  const tags = past ? past.labels.map((tag) => tag.toLowerCase()) : [];
  const types = past ? past.types.map((type) => type.toLowerCase()) : [];
  const text = [
    meeting.title,
    appName(meeting.app),
    past ? [past.summary ?? "", past.context, ...past.labels, ...past.types, ...peopleIn(past)].join(" ") : "",
  ]
    .join(" ")
    .toLowerCase();
  return words.every((word) => {
    if (!word.startsWith("#")) return text.includes(word);
    const tag = word.slice(1);
    return types.includes(tag) || tags.some((t) => t === tag || t.startsWith(`${tag}/`));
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
