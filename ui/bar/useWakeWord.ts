import { useEffect, useRef, useState } from "react";
import type { Dictation } from "../api/dictation";
import { onWakeWordHeard } from "../api/wake";

/** How long "I heard you" stays, so the person can judge each detection (RF-56). It starts at the detection and the
 * bar shows ~1.5 s later, once Whisper confirms it. */
const HEARD_MS = 3500;

/**
 * RF-56: `heard` while the "I heard you" pulse shows; `handsFree` while the dictation it started runs, which ends
 * by itself instead of on releasing Ctrl+Space. `onHeard` runs first on each detection: a new session.
 */
export function useWakeWord(dictation: Dictation, onHeard: () => void) {
  const [heard, setHeard] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  // The listener lives for the whole bar; the ref keeps it calling the latest `onHeard`.
  const latest = useRef(onHeard);
  latest.current = onHeard;

  useEffect(() => {
    let timer: number | undefined;
    const unlisten = onWakeWordHeard(() => {
      latest.current();
      window.clearTimeout(timer);
      setHeard(true);
      setHandsFree(true);
      timer = window.setTimeout(() => setHeard(false), HEARD_MS);
    });
    return () => {
      window.clearTimeout(timer);
      unlisten.then((stop) => stop());
    };
  }, []);

  const running = dictation.state === "recording" || dictation.state === "transcribing";
  useEffect(() => {
    if (!running && !heard) setHandsFree(false);
  }, [running, heard]);

  return { heard, handsFree };
}
