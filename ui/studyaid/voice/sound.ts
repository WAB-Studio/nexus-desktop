// What studyAid plays, one thing at a time: a word, a card, the partner's line, what the student recorded. Said in the
// app's voice, or in Windows' own when that one cannot (its voice is not on this PC yet, or the language has none).
import { saying } from "../../api/studyaidVoice";
import { url, type Url } from "../../api/studyaid";
import { saySystem } from "../lib/systemVoice";

/** Still connected speech, with time to tell its words apart. */
export const SLOW = 0.75;

let playing: HTMLAudioElement | null = null;
/** Changes with each thing asked for: a sound that comes after another one was is not played. */
let asked = Symbol();

/** From now on, `audio` is what plays. */
export function claimSound(audio: HTMLAudioElement | null) {
  asked = Symbol();
  if (playing !== audio) playing?.pause();
  playing = audio;
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
}
export const stopSound = () => claimSound(null);

/** Stopped, or not allowed before the student touches the page: nobody waits for it, and its button is there. */
export const isStopped = (error: unknown) => ["AbortError", "NotAllowedError"].includes((error as Error).name);

/** Answers, once it sounds, how many seconds it takes; rejects as `play` does. */
export async function playSound(src: string): Promise<number | undefined> {
  const audio = new Audio(src);
  claimSound(audio);
  await audio.play();
  return Number.isFinite(audio.duration) ? audio.duration : undefined;
}

interface Manner {
  rate?: number;
  /** One of Windows' voices for another language is better than nothing. */
  anyVoice?: boolean;
}

/** `false` when nothing can say it. */
export async function say(from: Url, text: string, language: string, { rate = 1, anyVoice }: Manner = {}): Promise<boolean> {
  stopSound();
  const mine = asked;
  try {
    const { src } = await saying(from, { text, language });
    if (mine !== asked) return true;
    playing = new Audio(src);
    playing.playbackRate = playing.defaultPlaybackRate = rate;
    await playing.play();
    return true;
  } catch (error) {
    return isStopped(error) || mine !== asked || saySystem(text, language, { rate, anyVoice });
  }
}

/** A word or a sentence by itself. */
export const sayWord = (text: string, language: string) => say(url`/api/tts`, text, language, { anyVoice: true });
