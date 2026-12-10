// The question alert's chime (RF-44): two short tones, a different pair per meeting slot, so two meetings at once
// don't sound alike. Made with Web Audio: no sound files.

/** Hz of the two tones per slot: the first meeting rises, the second falls, the third jumps a fifth up and back. */
const PAIRS: [number, number][] = [
  [660, 880],
  [880, 660],
  [523, 784],
];
const TONE_S = 0.12;
const GAP_S = 0.04;
const VOLUME = 0.15;

export function chimeTones(slot: number): [number, number] {
  return PAIRS[((slot % PAIRS.length) + PAIRS.length) % PAIRS.length];
}

let context: AudioContext | undefined;

export function playChime(slot: number) {
  context ??= new AudioContext();
  const now = context.currentTime;
  chimeTones(slot).forEach((hz, index) => {
    const start = now + index * (TONE_S + GAP_S);
    const tone = context!.createOscillator();
    const gain = context!.createGain();
    tone.type = "sine";
    tone.frequency.value = hz;
    // A quick fade in and out, so it doesn't click.
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(VOLUME, start + 0.01);
    gain.gain.linearRampToValueAtTime(0, start + TONE_S);
    tone.connect(gain).connect(context!.destination);
    tone.start(start);
    tone.stop(start + TONE_S);
  });
}
