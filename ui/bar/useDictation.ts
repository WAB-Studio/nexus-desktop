import { useEffect, useRef, useState } from "react";
import { onDictation, type Dictation } from "../api/dictation";

/**
 * Follows dictation for the bar: the dictated text goes to `onText` (with whether it points at the screen, RF-57), the rest is returned to show, with a way to
 * dismiss it ("Not now" on the model download).
 */
export function useDictation(onText: (text: string, screen: boolean) => void) {
  const [dictation, setDictation] = useState<Dictation>({ state: "idle" });
  // The listener lives for the whole bar; the ref keeps it calling the latest `onText`.
  const latest = useRef(onText);
  latest.current = onText;

  useEffect(() => {
    const unlisten = onDictation((next) => {
      if (next.state === "text") {
        setDictation({ state: "idle" });
        latest.current(next.text, next.screen);
      } else {
        setDictation(next);
      }
    });
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  return [dictation, () => setDictation({ state: "idle" })] as const;
}
