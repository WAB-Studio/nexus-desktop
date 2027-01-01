import { useCallback, useEffect, useRef, useState } from "react";
import type { DueCard } from "studyaid-client/api";
import { media } from "../data/client";
import { useLink } from "../data/live";
import { saySystem } from "../lib/systemVoice";
import { useLatest } from "../lib/useLatest";
import { isStopped, playSound, stopSound } from "../voice/sound";

/** What a card to hear asks to recognize, or the word of one to say once it was said, in the app's voice, else in Windows' own for its language. `unplayable` once
 * neither can say it: the card is then read. */
export function useCardAudio({ id, listen, language }: DueCard) {
  const [unplayable, setUnplayable] = useState(false);
  const linked = useLatest(useLink().state === "up");
  /** How long the app's voice takes, once it has played. */
  const seconds = useRef<number>(undefined);
  const play = useCallback(async () => {
    try {
      seconds.current = await playSound(media.card(id));
    } catch (error) {
      if (isStopped(error) || (listen && language && saySystem(listen, language))) return;
      // Without its server, it may still be playable later.
      if (linked.current) setUnplayable(true);
    }
  }, [id, listen, language, linked]);
  useEffect(() => stopSound, []);
  return { play, unplayable, seconds };
}
