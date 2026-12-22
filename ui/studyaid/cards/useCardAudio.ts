import { useCallback, useEffect, useRef, useState } from "react";
import type { DueCard } from "studyaid-client/api";
import { media } from "../data/client";
import { useLink } from "../data/live";
import { saySystem } from "../lib/systemVoice";
import { useLatest } from "../lib/useLatest";

/** What a listen card asks to recognize, in the app's voice, else in Windows' own for its language. `unplayable` once
 * neither can say it: the card is then read. */
export function useCardAudio({ id, listen, language }: DueCard) {
  const [unplayable, setUnplayable] = useState(false);
  const linked = useLatest(useLink().state === "up");
  const current = useRef<HTMLAudioElement | null>(null);
  /** How long the app's voice takes, once it has played. */
  const seconds = useRef<number>(undefined);

  const stop = useCallback(() => {
    current.current?.pause();
    current.current = null;
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  }, []);
  const play = useCallback(async () => {
    stop();
    const audio = new Audio(media.card(id));
    current.current = audio;
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration)) seconds.current = audio.duration;
    };
    try {
      await audio.play();
    } catch (error) {
      // Stopped, or not allowed before the first click: the play button is there.
      if (current.current !== audio || (error as Error).name === "NotAllowedError") return;
      if (listen && language && saySystem(listen, language)) return;
      // Without its server, it may still be playable later.
      if (linked.current) setUnplayable(true);
    }
  }, [id, listen, language, stop, linked]);
  useEffect(() => stop, [stop]);
  return { play, unplayable, seconds };
}
