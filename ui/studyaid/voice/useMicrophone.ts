// The student's microphone, which is one: whoever opens it closes the other box's first, whose words still reach it. What
// was said and has no words yet waits where it was said, also after the page closed (`recording.ts`).
import { useCallback, useEffect, useRef, useState } from "react";
import type { Heard } from "studyaid-client/recordings";
import { api } from "../data/client";
import { useConnected } from "../data/connection";
import { failure } from "../data/server";
import i18n from "../i18n";
import { useAwake } from "../lib/useAwake";
import { useLatest } from "../lib/useLatest";
import { platform, type Failure, type Recording } from "../platform";
import { heardIn, playbackOf, record, used, useWaiting, wait } from "./recording";
import { stopSound } from "./sound";
import { useHears } from "./voices";

export interface Microphone {
  state: "idle" | "opening" | "listening" | "writing";
  /** What went wrong, for the student; with `retry`, what was said is still there. `closed`: the microphone did not open, and
   * not because something else has it. */
  problem: { text: string; retry?: () => void; closed?: boolean } | null;
  /** Of the recording under way, or of the last one. */
  seconds: number;
  /** It had as much as it takes, and ended by itself. */
  full: boolean;
  /** It takes no answer now. */
  off: boolean;
  start: () => void;
  /** Ends it: what was heard goes to its box. */
  stop: () => void;
  /** Of what has its Stop button, and shows how loud it is: it gets `--level`, 0 to 1. */
  meter: (element: HTMLElement | null) => void;
}

/** What was said, and what was heard in it. */
export interface Spoken {
  recording: string;
  seconds: number;
  heard: Heard;
  /** What `<audio>` takes to play it back, while it can. */
  path?: string;
}

/** Of one answer, for the server. */
export const MOST_RECORDINGS = 10;

/** Why nothing is recorded, by the text that says each; any other reason is the server's. */
const WHY: Record<string, string> = {
  microphone: "settings:dictation.error.audio-capture",
  microphone_denied: "studyaid.view.voice.denied",
  microphone_in_use: "settings:dictation.error.in-use",
  nothing_recorded: "settings:dictation.error.no-speech",
};
const whyNot = (error: unknown) => {
  const { code } = error as Failure;
  return code in WHY ? i18n.t(WHY[code]) : failure(error).message;
};

/** Ends the recording of whoever has the microphone, and answers once its words are where they go. */
let current: (() => Promise<void>) | null = null;

/** From a whisper near the microphone to a loud voice. */
const loudness = (db: number) => Math.min(1, Math.max(0, (db + 50) / 40));

export function useMicrophone(options: {
  /** Where it is said: of this box alone, and the same each time it opens. */
  place: string;
  /** BCP-47. */
  language: string;
  /** Only its words are wanted. */
  dictation?: boolean;
  /** What is said takes the place of what was said before, which is not wanted any more. */
  instead?: boolean;
  /** Its box takes no answer now, as with no computer to hear it. */
  off?: boolean;
  /** Its words go where they go. Answers what to tell the student when they are no use, or `false` when they were not taken:
   * what was said waits. */
  onHeard: (spoken: Spoken) => string | boolean | void;
  /** The server has it, and nobody could hear it yet. */
  onKept?: (recording: string) => void;
}): Microphone {
  const { place } = options;
  const connected = useConnected();
  const off = !!options.off || !connected;
  const [state, setState] = useState<Microphone["state"]>("idle");
  const [problem, setProblem] = useState<Microphone["problem"]>(null);
  const [seconds, setSeconds] = useState(0);
  const [full, setFull] = useState(false);
  const hears = useHears();
  const latest = useLatest({ ...options, hears });
  const finishing = useRef<(() => Promise<void>) | null>(null);
  const level = useRef<HTMLElement | null>(null);
  const waiting = useWaiting(place);
  /** The last one said here, and why it did not get there. */
  const said = useRef<string>(undefined);
  const [unsent, setUnsent] = useState<{ id: string; why: string } | null>(null);

  const hear = useCallback(
    async (recording: Recording) => {
      const { id, seconds } = recording;
      setProblem(null);
      setUnsent(null);
      setState("writing");
      try {
        const heard = await heardIn(recording);
        const { onHeard, onKept, instead } = latest.current;
        if (heard) {
          const answer = onHeard({ recording: id, seconds, heard, path: playbackOf(id) });
          if (typeof answer === "string") setProblem({ text: answer });
          if (answer === false) wait(recording);
          else await used(recording, instead).catch(() => {});
        } else {
          wait(recording);
          onKept?.(id);
        }
      } catch (error) {
        wait(recording);
        setUnsent({ id, why: (error as Error).message });
      }
      setState("idle");
    },
    [latest],
  );

  const start = useCallback(async () => {
    if (finishing.current) return;
    const { place, language, dictation = false, hears } = latest.current;
    setProblem(null);
    if (hears === "missing" || hears === "coming") return setProblem({ text: i18n.t(`settings:dictation.${hears === "missing" ? "unsupported" : "downloading"}`) });
    let end: (() => Promise<Recording>) | undefined;
    const finish = async () => {
      await opened;
      if (!end || finishing.current !== finish) return;
      free();
      setState("writing");
      try {
        const recording = await end();
        said.current = recording.id;
        await hear(recording);
      } catch (error) {
        setState("idle");
        setProblem({ text: whyNot(error) });
      }
    };
    const free = () => {
      finishing.current = null;
      if (current === finish) current = null;
    };
    const open = async (before: (() => Promise<void>) | null) => {
      stopSound();
      if (before) await before();
      // The model loads while they speak.
      void api.prepare(["hear"]).catch(() => {});
      try {
        end = await record(
          { place, language, dictation },
          {
            onLevel: (seconds, db) => {
              level.current?.style.setProperty("--level", `${loudness(db)}`);
              setSeconds(Math.floor(seconds));
            },
            onOver: (full) => {
              setFull(full);
              void finish();
            },
          },
        );
        setState("listening");
      } catch (error) {
        free();
        setState("idle");
        const { code } = error as Failure;
        setProblem({ text: whyNot(error), closed: code !== "microphone_in_use" });
      }
    };
    const before = current;
    current = finishing.current = finish;
    setSeconds(0);
    setFull(false);
    setState("opening");
    const opened = open(before);
  }, [latest, hear]);
  const stop = useCallback(() => void finishing.current?.(), []);
  // Left while it records: what was said is still the student's.
  useEffect(() => stop, [stop]);
  // Nor is it ever open where its Stop button is not: it takes no answer any more, or its tab is not the one on screen.
  useEffect(() => {
    if (off) stop();
    if (off || state !== "listening" || !level.current) return;
    const shown = new ResizeObserver(() => !level.current?.offsetWidth && stop());
    shown.observe(level.current);
    return () => shown.disconnect();
  }, [off, state, stop]);
  useAwake(state === "listening");

  const left = state === "idle" ? waiting : undefined;
  useEffect(() => {
    // One from before waits until it is asked for: its place may be another's by now.
    if (!left || left.id !== said.current) return;
    const listening = platform.server.onNews((news) => {
      if (news.event === "recording_heard" && news.data.recording === left.id) void hear(left);
    });
    return () => {
      listening.then((stop) => stop());
    };
  }, [left, hear]);

  return {
    state,
    problem:
      problem ??
      (left
        ? {
            text: unsent?.id === left.id ? i18n.t("studyaid.view.voice.unsent", { error: unsent.why }) : i18n.t("studyaid.view.voice.kept"),
            retry: () => void hear(left),
          }
        : null),
    seconds,
    full,
    off,
    start: () => void start(),
    stop,
    meter: useCallback((element) => void (level.current = element), []),
  };
}
