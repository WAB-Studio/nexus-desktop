import { useEffect, useState } from "react";
import type { Dictation } from "../api/dictation";
import { onWakeWordHeard } from "../api/wake";

/** How long "I heard you" stays, so the person can judge each detection (RF-44). */
const HEARD_MS = 2000;

/**
 * RF-44: `heard` while the "I heard you" pulse shows; `handsFree` while the dictation it started runs, which ends
 * by itself instead of on releasing Ctrl+Space.
 */
export function useWakeWord(dictation: Dictation) {
  const [heard, setHeard] = useState(false);
  const [handsFree, setHandsFree] = useState(false);

  useEffect(() => {
    let timer: number | undefined;
    const unlisten = onWakeWordHeard(() => {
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
