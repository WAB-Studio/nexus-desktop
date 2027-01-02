// What studyAid plays, one thing at a time and through one `<audio>`: a word, a card, the partner's line, what the student
// recorded. What the server cannot have said now, the system's own voice says, where its text may be read.
import type { RecordingCredit } from "studyaid-client/bank";
import type { SoundExample } from "studyaid-client/sounds";
import { api, media } from "../data/client";
import { url } from "../data/server";
import { saySystem } from "../lib/systemVoice";
import type { Url } from "../platform";
import { wav } from "./recording";

/** Heard as slower even in a word of half a second, and still connected speech: at half the speed a sentence breaks up. */
export const SLOW = 0.6;

let one: HTMLAudioElement | undefined;
let sounded = false;
export const audio = () => {
  if (!one) {
    one = new Audio();
    one.addEventListener("playing", () => (sounded = true), { once: true });
  }
  return one;
};

/** At each touch until something sounds: an iPhone plays later, as when a sound takes seconds to come, only what played in
 * one. What was tried before the first touch did not sound. */
export async function unlockSound() {
  const element = audio();
  if (sounded || !element.paused) return;
  element.src = URL.createObjectURL(new Blob([wav([new Int16Array(800)])], { type: "audio/wav" }));
  await element.play().catch(() => {});
}

/** Changes with each thing asked for: a sound that comes after another one was is not played. */
let asked = Symbol();
let lost = () => {};

/** From now on what plays is of whoever calls, until another does (`onLost`). Answers whether it still is. */
export function takeSound(onLost = () => {}): () => boolean {
  const mine = (asked = Symbol());
  lost();
  lost = onLost;
  one?.pause();
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  return () => mine === asked;
}
export const stopSound = () => void takeSound();

/** Stopped, or not allowed before the student touches the page: nobody waits for it, and its button is there. */
export const isStopped = (error: unknown) => ["AbortError", "NotAllowedError"].includes((error as Error).name);

/** Answers, once it sounds, how many seconds it takes; rejects as `play` does, and as what it is asked from. `at`: the second
 * it starts at. */
export async function playSound(from: string | Promise<string>, { rate = 1, at = 0, isMine = takeSound() } = {}): Promise<number | undefined> {
  const src = await from;
  if (!isMine()) throw new DOMException("Another sound was asked for", "AbortError");
  const element = audio();
  element.src = src;
  element.defaultPlaybackRate = element.playbackRate = rate;
  if (at) element.currentTime = at;
  await element.play();
  return Number.isFinite(element.duration) ? element.duration : undefined;
}

interface Manner {
  rate?: number;
  /** One of the system's voices for another language is better than nothing. */
  anyVoice?: boolean;
  /** Whom to thank, when a person says it. */
  onCredit?: (credit: RecordingCredit | null) => void;
}

/** `false` when nothing can say it. */
export async function say(from: Url, text: string, language: string, { rate, anyVoice, onCredit }: Manner = {}): Promise<boolean> {
  const isMine = takeSound();
  try {
    const { audio, credit } = await api.said(from, { text, language });
    if (!isMine()) return true;
    onCredit?.(credit);
    await playSound(media.said(audio), { rate, isMine });
    return true;
  } catch (error) {
    return isStopped(error) || !isMine() || saySystem(text, language, { rate, anyVoice });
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
