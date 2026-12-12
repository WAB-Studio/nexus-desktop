import { useEffect, useRef, useState } from "react";
import { onDictation, type Dictation, type DictationWindow } from "../api/dictation";

/**
 * Follows the dictation of `window`'s field (the bar, or Home's ask field): the words heard so far go to `onPartial`
 * while the person speaks, the final text to `onText`, and the rest is returned to show, with a way to dismiss it
 * ("Not now" on the model download).
 */
export function useDictation(
  window: DictationWindow,
  onText: (text: string) => void,
  onPartial: (text: string) => void,
) {
  const [dictation, setDictation] = useState<Dictation>({ state: "idle" });
  // The listener lives as long as the field; the refs keep it calling the latest callbacks.
  const latest = useRef({ onText, onPartial });
  latest.current = { onText, onPartial };
  // A late partial after Esc or a new session's start is not this session's: only one while dictating shows.
  const dictating = useRef(false);

  useEffect(() => {
    const unlisten = onDictation((next) => {
      if (next.state === "partial") {
        if (dictating.current) latest.current.onPartial(next.text);
        return;
      }
      dictating.current = next.state === "recording" || next.state === "transcribing";
      if (next.state === "text") {
        setDictation({ state: "idle" });
        latest.current.onText(next.text);
      } else {
        setDictation(next);
      }
    }, window);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  return [dictation, () => setDictation({ state: "idle" })] as const;
}
