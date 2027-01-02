import { useEffect } from "react";

/** A phone left on the table goes off all the same: the longest take is six minutes. */
const FORGOTTEN_MS = 10 * 60_000;

/** Keeps the screen on while `on`: a phone that goes off takes the microphone with it. `since`: changes with each thing that
 * happens, and from the last one it waits some minutes. */
export function useAwake(on: boolean, since?: unknown) {
  useEffect(() => {
    if (!on) return;
    let lock: Promise<WakeLockSentinel | null> | undefined;
    // The browser lets it go each time the page is hidden.
    const ask = () => {
      if (document.visibilityState === "visible") lock = navigator.wakeLock?.request("screen").catch(() => null);
    };
    const rest = () => {
      document.removeEventListener("visibilitychange", ask);
      clearTimeout(timer);
      void lock?.then((held) => held?.release());
    };
    const timer = setTimeout(rest, FORGOTTEN_MS);
    document.addEventListener("visibilitychange", ask);
    ask();
    return rest;
  }, [on, since]);
}
