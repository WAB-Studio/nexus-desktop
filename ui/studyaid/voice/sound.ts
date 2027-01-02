// What studyAid plays, one thing at a time: a word, a card, the partner's line, what the student recorded. Said in the
// app's voice, or in Windows' own when that one cannot (its voice is not on this PC yet, or the language has none).
import { saying } from "../../api/studyaidVoice";
import type { RecordingCredit } from "studyaid-client/bank";
import type { SoundExample } from "studyaid-client/sounds";
import { media } from "../data/client";
import { url } from "../data/server";
import { saySystem } from "../lib/systemVoice";
import type { Url } from "../platform";

/** Heard as slower even in a word of half a second, and still connected speech: at half the speed a sentence breaks up. */
export const SLOW = 0.6;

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

/** Answers, once it sounds, how many seconds it takes; rejects as `play` does, and as what it is asked from. */
export async function playSound(from: string | Promise<string>): Promise<number | undefined> {
  stopSound();
  const mine = asked;
  const src = await from;
  if (mine !== asked) throw new DOMException("Another sound was asked for", "AbortError");
  const audio = new Audio(src);
  claimSound(audio);
  await audio.play();
  return Number.isFinite(audio.duration) ? audio.duration : undefined;
}

interface Manner {
  rate?: number;
  /** One of Windows' voices for another language is better than nothing. */
  anyVoice?: boolean;
  /** Whom to thank, when a person says it. */
  onCredit?: (credit: RecordingCredit | null) => void;
}

/** `false` when nothing can say it. */
export async function say(from: Url, text: string, language: string, { rate = 1, anyVoice, onCredit }: Manner = {}): Promise<boolean> {
  stopSound();
  const mine = asked;
  try {
    const { src, credit } = await saying(from, { text, language });
    if (mine !== asked) return true;
    onCredit?.(credit);
    playing = new Audio(src);
    playing.playbackRate = playing.defaultPlaybackRate = rate;
    await playing.play();
    return true;
  } catch (error) {
    return isStopped(error) || mine !== asked || saySystem(text, language, { rate, anyVoice });
  }
}

/** A word or a sentence by itself. */
export const sayWord = (text: string, language: string, onCredit?: Manner["onCredit"]) => say(url`/api/tts`, text, language, { anyVoice: true, onCredit });

/** A sound's word: its recording, or the app's voice without one or when it cannot be had. */
export async function sayExample({ word, recording }: SoundExample, language: string) {
  if (!recording) return sayWord(word, language);
  try {
    await playSound(media.recording(recording));
  } catch (error) {
    if (!isStopped(error)) await sayWord(word, language);
  }
}
