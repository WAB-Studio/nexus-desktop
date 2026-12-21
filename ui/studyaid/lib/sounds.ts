// Short sounds for what finishes while the student looks elsewhere: an exercise generated, a syllabus proposal,
// a review, a failure. Synthesized with Web Audio (no files). The volume is the student's choice on this device
// (localStorage, a per-viewer convenience), like the theme. Browsers keep audio locked until the first click or
// key on the page, so the context is created then; a sound before that is skipped.

import { useSyncExternalStore } from "react";

export const SOUND_LEVELS = ["off", "low", "medium", "high"] as const;
export type SoundLevel = (typeof SOUND_LEVELS)[number];
export type Sound = "ready" | "proposal" | "review" | "error" | "right" | "wrong";

const KEY = "studyaid.sounds";
const GAIN: Record<SoundLevel, number> = { off: 0, low: 0.12, medium: 0.3, high: 0.6 };

interface Note {
  /** Hz. */
  freq: number;
  /** Seconds after the start. */
  at: number;
  /** Seconds. */
  length: number;
  wave?: OscillatorType;
  /** 0..1, relative to the level. */
  gain?: number;
}

// Notes: C5 523, E5 659, G5 784, C6 1047, G4 392, D5 587, A3 220, F3 175.
const SOUNDS: Record<Sound, Note[]> = {
  /** Something ready to open: a rising arpeggio. */
  ready: [
    { freq: 523, at: 0, length: 0.18 },
    { freq: 659, at: 0.09, length: 0.18 },
    { freq: 784, at: 0.18, length: 0.18 },
    { freq: 1047, at: 0.27, length: 0.35, gain: 0.8 },
  ],
  /** A proposal to read: two notes, a fifth apart. */
  proposal: [
    { freq: 392, at: 0, length: 0.22, wave: "triangle" },
    { freq: 587, at: 0.14, length: 0.4, wave: "triangle" },
  ],
  /** A review to read: a soft bell. */
  review: [
    { freq: 659, at: 0, length: 0.5 },
    { freq: 1318, at: 0, length: 0.3, gain: 0.25 },
  ],
  /** Something failed: two low notes going down. */
  error: [
    { freq: 220, at: 0, length: 0.2, wave: "triangle" },
    { freq: 175, at: 0.16, length: 0.35, wave: "triangle" },
  ],
  /** An answer right: one short high note. */
  right: [{ freq: 784, at: 0, length: 0.15, gain: 0.6 }],
  /** An answer wrong: one short low note. */
  wrong: [{ freq: 262, at: 0, length: 0.18, wave: "triangle", gain: 0.6 }],
};

function stored(): SoundLevel {
  try {
    const v = localStorage.getItem(KEY);
    return SOUND_LEVELS.find((l) => l === v) ?? "medium";
  } catch {
    return "medium";
  }
}

let level: SoundLevel = stored();
let ctx: AudioContext | null = null;
const listeners = new Set<() => void>();

function unlock() {
  if (ctx) return void ctx.resume().catch(() => {});
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (Ctor) ctx = new Ctor();
}

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", unlock, { capture: true });
  window.addEventListener("keydown", unlock, { capture: true });
}

/** Plays a sound at the student's level; nothing when off or before the page was ever clicked. */
export function playSound(sound: Sound, at: SoundLevel = level): void {
  const volume = GAIN[at];
  if (!volume || !ctx || ctx.state === "closed") return;
  const c = ctx;
  if (c.state === "suspended") void c.resume().catch(() => {});
  const start = c.currentTime + 0.02;
  for (const n of SOUNDS[sound]) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = n.wave ?? "sine";
    osc.frequency.value = n.freq;
    const t0 = start + n.at;
    const peak = volume * (n.gain ?? 1);
    // A quick attack and an exponential fade: no clicks.
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n.length);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + n.length + 0.05);
  }
}

export function setSoundLevel(l: SoundLevel): void {
  level = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    // No storage: the choice lasts until the page reloads.
  }
  for (const x of listeners) x();
  // A sample of the new level (the change itself was a click, so audio is unlocked).
  unlock();
  playSound("ready", l);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useSoundLevel(): SoundLevel {
  return useSyncExternalStore(subscribe, () => level);
}
