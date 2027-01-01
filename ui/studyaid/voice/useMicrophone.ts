// The student's microphone, which is one: whoever opens it closes the other box's first, whose words still reach it. What
// is recorded is heard on this PC, by the core. Nothing said is dropped: only Nexus's window closing does that.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiError } from "../../api/studyaid";
import { onHearing, onLevel, startRecording, waitsInTheCore } from "../../api/studyaidVoice";
import i18n from "../i18n";
import { useLatest } from "../lib/useLatest";
import { stopSound } from "./sound";

export interface Microphone {
  state: "idle" | "opening" | "listening" | "writing";
  /** What went wrong, for the student; with `retry`, what was said is still there. `closed`: the microphone did not open, and
   * not because something else has it. */
  problem: { text: string; retry?: () => void; closed?: boolean } | null;
  /** Of the recording under way, or of the last one. */
  seconds: number;
  /** It had as much as it takes, and ended by itself. */
  full: boolean;
  /** How much of a long recording is written down, 0 to 100. */
  percent: number | undefined;
  start: () => void;
  /** Ends it: what was heard goes to its box. */
  stop: () => void;
  /** Of what shows how loud it is: it gets `--level`, 0 to 1. */
  meter: (element: HTMLElement | null) => void;
}

/** Of one answer, for the server. */
export const MOST_RECORDINGS = 10;

/** Ends a recording, and answers once its words are where they go. */
type Finish = () => Promise<void>;
/** Whose the microphone is. */
let current: Finish | null = null;
/** The recording the core has and the server does not: another one would take its place. */
let unsent: Finish | null = null;

/** From a whisper near the microphone to a loud voice. */
const loudness = (db: number) => Math.min(1, Math.max(0, (db + 50) / 40));

export function useMicrophone<T>(options: {
  /** Ends the recording in the core and answers what was heard. */
  end: () => Promise<T>;
  /** `seconds`: how long it recorded. Answers what to tell the student when it is no use. */
  onHeard: (heard: T, seconds: number) => string | void;
}): Microphone {
  const [state, setState] = useState<Microphone["state"]>("idle");
  const [problem, setProblem] = useState<Microphone["problem"]>(null);
  const [seconds, setSeconds] = useState(0);
  const [full, setFull] = useState(false);
  const [percent, setPercent] = useState<number>();
  const latest = useLatest(options);
  const mine = useRef<Finish | null>(null);
  const level = useRef<HTMLElement | null>(null);

  const start = useCallback(async () => {
    if (mine.current) return;
    let began: number | undefined;
    const others = [current, unsent];
    unsent = null;
    const hear = async (seconds: number) => {
      setProblem(null);
      setState("writing");
      try {
        const useless = latest.current.onHeard(await latest.current.end(), seconds);
        if (useless) setProblem({ text: useless });
      } catch (error) {
        const { message } = error as Error;
        const again = async () => {
          if (unsent === again) unsent = null;
          await hear(seconds);
        };
        const waits = waitsInTheCore(error as ApiError);
        if (waits) unsent = again;
        // What records meanwhile would be ended in its place.
        setProblem({ text: waits ? i18n.t("spoken.notKept", { ns: "settings", error: message }) : message, ...(waits && { retry: () => void Promise.resolve(current?.()).then(again) }) });
      }
      setState("idle");
    };
    const finish = async () => {
      await opened;
      if (began === undefined || mine.current !== finish) return;
      free();
      await hear((performance.now() - began) / 1000);
    };
    const free = () => {
      mine.current = null;
      if (current === finish) current = null;
    };
    const open = async () => {
      stopSound();
      for (const other of others) await other?.();
      try {
        await startRecording();
        began = performance.now();
        setState("listening");
      } catch (error) {
        free();
        setState("idle");
        const { message, code } = error as ApiError;
        setProblem({ text: message, closed: code !== "microphone_in_use" });
      }
    };
    current = mine.current = finish;
    setProblem(null);
    setSeconds(0);
    setFull(false);
    setState("opening");
    const opened = open();
  }, [latest]);
  const stop = useCallback(() => void mine.current?.(), []);

  useEffect(() => {
    if (state !== "listening") return;
    const listening = onLevel(({ seconds, db, full }) => {
      level.current?.style.setProperty("--level", `${loudness(db)}`);
      setSeconds(Math.floor(seconds));
      if (!full) return;
      setFull(true);
      stop();
    });
    return () => {
      listening.then((unlisten) => unlisten());
    };
  }, [state, stop]);
  useEffect(() => {
    if (state !== "writing") return;
    const hearing = onHearing(setPercent);
    return () => {
      hearing.then((unlisten) => unlisten());
      setPercent(undefined);
    };
  }, [state]);
  // Left while it records: what was said is still the student's.
  useEffect(() => stop, [stop]);

  return {
    state,
    problem,
    seconds,
    full,
    percent,
    start: () => void start(),
    stop,
    meter: useCallback((element) => void (level.current = element), []),
  };
}
