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
 * What a meeting is called: its own title (the summary's, a rename, or the call's while it records or processes);
 * without one, its call app's name, or "Untitled meeting" for one recorded by hand, as Meeting Transcriber's
 * "Unnamed" (R5-09: the date is on the line under it already).
 */
export function titleOf(entry: Entry, t: TFunction): string {
  if (entry.meeting.title) return entry.meeting.title;
  const { app } = entry.meeting;
  return app !== "other" ? t(`meetings.apps.${app}`) : t("meetings.untitled");
}

/** It has a title of its own; unnamed ones are drawn muted, as Meeting Transcriber's. */
export const isNamed = (entry: Entry) => !!entry.meeting.title;

/** Every tag (meeting type) used, sorted: the flat, secondary classification. */
export const allTags = (past: PastMeeting[]) => [...new Set(past.flatMap((m) => m.types))].sort();

/** A label path as its breadcrumb: `techsed/corresur` → `techsed › corresur`. */
export const crumb = (path: string) => path.split("/").join(" › ");

/** Who spoke in a meeting, as named in "Who is who". */
export const peopleIn = (meeting: PastMeeting) => [...new Set(Object.values(meeting.voices))];

/**
 * Each word of `query` must match, ignoring case: a `#tag` word keeps meetings with that tag (type, `#demo`); any
 * other word looks in the title, summary, app, what it was recorded from, its label, tags and the people who spoke.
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
  return words.every((word) => (word.startsWith("#") ? hasTag(entry, word.slice(1)) : text.includes(word)));
}

/** Has this tag (meeting type); case ignored. */
export const hasTag = (entry: Entry, tag: string) =>
  entry.kind === "past" && entry.meeting.types.some((type) => type.toLowerCase() === tag.toLowerCase());

/** Its label is this one or nested under it (`work` keeps `work/nexus`); case ignored. */
export function isUnder(entry: Entry, path: string): boolean {
  if (entry.kind !== "past") return false;
  const wanted = path.toLowerCase();
  return entry.meeting.labels.some((label) => label.toLowerCase() === wanted || label.toLowerCase().startsWith(`${wanted}/`));
}

/** The query's plain words, for the full-text search: `#tags` filter here, not there. */
export const plainWords = (query: string) =>
  query
    .split(/\s+/)
    .filter((word) => word && !word.startsWith("#"))
    .join(" ");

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
