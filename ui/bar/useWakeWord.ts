import { useEffect, useRef, useState } from "react";
import type { Dictation } from "../api/dictation";
import { onWakeScreen, onWakeWordHeard } from "../api/wake";

/** How long "I heard you" stays, so the person can judge each detection (RF-56). */
const HEARD_MS = 2000;

/**
 * RF-56: `heard` while the "I heard you" pulse shows; `handsFree` while the dictation it started runs, which ends
 * by itself instead of on releasing Ctrl+Space. RF-57: the screen captured on the word goes to `attach`, and `shot`
 * says it is there until the dictation's text decides whether it goes.
 */
export function useWakeWord(dictation: Dictation, attach: (file: File) => void) {
  const [heard, setHeard] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [shot, setShot] = useState(false);
  const latestAttach = useRef(attach);
  latestAttach.current = attach;

  useEffect(() => {
    const unlisten = onWakeScreen((png) => {
      setShot(true);
      latestAttach.current(png);
    });
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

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

  return { heard, handsFree, shot, clearShot: () => setShot(false) };
}
