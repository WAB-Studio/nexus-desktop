// The meeting list's model: what the core still follows (processing, cut short) and what is processed.
import type { CurrentMeeting, MeetingApp, PastMeeting } from "../api/meetings";

export type Entry =
  | { kind: "past"; id: string; meeting: PastMeeting }
  | { kind: "current"; id: string; meeting: CurrentMeeting };

/** Processing and cut-short meetings first, then the processed ones, newest first. */
export function entries(now: CurrentMeeting[], past: PastMeeting[]): Entry[] {
  const current = now.filter((m) => m.stage.kind === "processing" || m.stage.kind === "interrupted");
  const ids = new Set(current.map((m) => m.id));
  return [
    ...current.map((meeting): Entry => ({ kind: "current", id: meeting.id, meeting })),
    ...past.filter((m) => !ids.has(m.id)).map((meeting): Entry => ({ kind: "past", id: meeting.id, meeting })),
  ];
}

/** Every #tag used, sorted. */
export const allTags = (past: PastMeeting[]) => [...new Set(past.flatMap((m) => m.tags))].sort();

/**
 * Each word of `query` must match, ignoring case: a `#tag` word keeps meetings with that tag or one nested under it
 * (`#work` keeps `work/nexus`); any other word looks in the title, summary, app and server.
 */
export function matches(entry: Entry, query: string, appName: (app: MeetingApp) => string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const { meeting } = entry;
  const tags = entry.kind === "past" ? entry.meeting.tags.map((tag) => tag.toLowerCase()) : [];
  const text = [
    meeting.title,
    appName(meeting.app),
    entry.kind === "past" ? `${entry.meeting.summary} ${entry.meeting.server ?? ""}` : "",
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

/** One transcript line, from `transcript.md`'s `[hh:mm:ss] speaker: text`, with ` (?)` on doubtful lines. */
export type Line = { at: string; speaker: string; text: string; doubtful: boolean };

export function parseTranscript(markdown: string): Line[] {
  return markdown
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => {
      const match = line.match(/^\[(\d{2}:\d{2}:\d{2})\] ([^:]+): (.*?)( \(\?\))?$/);
      if (!match) return { at: "", speaker: "", text: line, doubtful: false };
      const [, at, speaker, text, doubt] = match;
      return { at: at.replace(/^00:/, ""), speaker, text, doubtful: Boolean(doubt) };
    });
}
