// The meeting list's model: what the core still follows (processing, cut short) and what is processed.
import type { TFunction } from "i18next";
import type { CurrentMeeting, MeetingApp, PastMeeting, Turn } from "../api/meetings";
import { clock } from "./live";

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
 * name, or "Untitled meeting" for one recorded by hand, as Meeting Transcriber's "Unnamed" (R5-09: the date is on
 * the line under it already). Never a window's or a tab's title.
 */
export function titleOf(entry: Entry, t: TFunction): string {
  if (entry.kind === "past" && entry.meeting.title) return entry.meeting.title;
  const { app } = entry.meeting;
  return app !== "other" ? t(`meetings.apps.${app}`) : t("meetings.untitled");
}

/** It has a title of its own; unnamed ones are drawn muted, as Meeting Transcriber's. */
export const isNamed = (entry: Entry) => entry.kind === "past" && !!entry.meeting.title;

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
  const text = [
    meeting.title,
    appName(meeting.app),
    past ? [past.summary ?? "", past.context, ...past.labels, ...past.types, ...peopleIn(past)].join(" ") : "",
  ]
    .join(" ")
    .toLowerCase();
  return words.every((word) => {
    if (!word.startsWith("#")) return text.includes(word);
    return isUnder(entry, word.slice(1));
  });
}

/** Has this type, or this label or one nested under it (`work` keeps `work/nexus`); case ignored. */
export function isUnder(entry: Entry, tag: string): boolean {
  if (entry.kind !== "past") return false;
  const wanted = tag.toLowerCase();
  return (
    entry.meeting.types.some((type) => type.toLowerCase() === wanted) ||
    entry.meeting.labels.some((label) => label.toLowerCase() === wanted || label.toLowerCase().startsWith(`${wanted}/`))
  );
}

/** Adds `#tag` to the query, or takes it out if it is there. */
export function toggleTag(query: string, tag: string): string {
  const word = `#${tag}`;
  const words = query.split(/\s+/).filter(Boolean);
  const kept = words.filter((w) => w.toLowerCase() !== word.toLowerCase());
  return (kept.length === words.length ? [...words, word] : kept).join(" ");
}

/** One transcript line as the views show it; `speaker` is the voice label (`ch0:speaker_1`, `ch1:speaker_0`). */
export type Line = {
  ordinal: number;
  at: string;
  ms: number;
  endMs: number;
  speaker: string;
  text: string;
  doubtful: boolean;
};

export const toLines = (turns: Turn[]): Line[] =>
  turns.map((turn) => ({
    ordinal: turn.ordinal,
    at: clock(turn.start_ms),
    ms: turn.start_ms,
    endMs: turn.end_ms,
    speaker: turn.speaker_label,
    text: turn.text,
    doubtful: turn.confidence === 0,
  }));
