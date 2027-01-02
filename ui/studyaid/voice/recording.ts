// What the student says, from the microphone to its words (`app/shared/recordings.ts`), the same in every client. It is cut
// at a pause while it is said, and each block goes up at once to be heard. Nothing said is lost: a block is on this device
// before it is sent and until the server has it, the one being said too, so what an earlier page left goes up by itself
// (`sendLeft`) and waits where it was said (`useWaiting`), for the student to use it.
import { useSyncExternalStore } from "react";
import { CUT_AFTER, CUT_SILENCE, MOST_BLOCK_SECONDS, MOST_SECONDS, RECORDING_RATE, type Heard, type RecordingEnd } from "studyaid-client/recordings";
import { answered, failure, request, url } from "../data/server";
import { platform, type Failure, type Recording } from "../platform";

/** 20 ms: what loudness is measured over. */
const FRAME = RECORDING_RATE / 50;
const A_SECOND = 50;
/** Frames. A sound shorter than this, a click, is nobody speaking. */
const SOUND = 5;
/** Frames between two looks at it: how loud it is, and whether to cut. */
const LOOK = 5;
/** Frames between two keepings of the block being said: what is lost if all stops, at most. */
const KEEP = 2 * A_SECOND;
/** In seconds. Less is a tap, not speech. */
const LEAST_SECONDS = 0.3;
/** Of the last recordings, the ones that can be heard again. */
const MINE_KEPT = 12;

/** Where someone speaks, as Nexus measures it when it hears (`whisper/words.rs`): what is over the room's own noise, taken
 * from the quietest tenth. */
function spoken(power: number[]): [from: number, to: number][] {
  const mean = (near: number[]) => near.reduce((sum, one) => sum + one, 0) / near.length;
  const even = power.map((_, at) => mean(power.slice(Math.max(0, at - 1), at + 2)));
  const sorted = even.toSorted((a, b) => a - b);
  const loudest = sorted.at(-1) ?? 0;
  const room = sorted[Math.floor(sorted.length / 10)] ?? 0;
  if (loudest <= room * 4) return [];
  const speech = Math.min(Math.max(room * 1.6, loudest * 0.001), loudest / 3);
  const spans: [number, number][] = [];
  even.forEach((one, at) => {
    if (one <= speech) return;
    const last = spans.at(-1);
    if (last?.[1] === at) last[1]++;
    else spans.push([at, at + 1]);
  });
  return spans.filter(([from, to]) => to - from >= SOUND);
}

/** Where to end a block, in frames, by how loud each of its frames is, or nothing yet: in the first silence once it is long
 * enough, or else in the longest. What is after it is never too short to be heard by itself. */
export function cutAt(power: number[]): number | undefined {
  const least = (CUT_AFTER - CUT_SILENCE) * A_SECOND;
  const end = power.length - A_SECOND;
  if (end < CUT_AFTER * A_SECOND) return;
  const speech = spoken(power);
  const silences = [...speech.map(([from]) => from), power.length]
    .map((to, at) => [Math.max(speech[at - 1]?.[1] ?? 0, least), Math.min(to, end)])
    .filter(([from, to]) => to > from);
  const middle = ([from, to]: number[]) => Math.floor((from + to) / 2);
  const long = silences.find(([from, to]) => to - from >= CUT_SILENCE * A_SECOND);
  if (long) return middle(long);
  if (power.length < MOST_BLOCK_SECONDS * A_SECOND) return;
  const longest = silences.toSorted((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
  return longest ? middle(longest) : end;
}

/** The file of some samples. */
export function wav(parts: Int16Array[]): Uint8Array<ArrayBuffer> {
  const size = parts.reduce((sum, { byteLength }) => sum + byteLength, 0);
  const file = new DataView(new ArrayBuffer(44 + size));
  const text = (at: number, value: string) => [...value].forEach((letter, i) => file.setUint8(at + i, letter.charCodeAt(0)));
  text(0, "RIFF");
  file.setUint32(4, 36 + size, true);
  text(8, "WAVEfmt ");
  file.setUint32(16, 16, true);
  file.setUint16(20, 1, true);
  file.setUint16(22, 1, true);
  file.setUint32(24, RECORDING_RATE, true);
  file.setUint32(28, RECORDING_RATE * 2, true);
  file.setUint16(32, 2, true);
  file.setUint16(34, 16, true);
  text(36, "data");
  file.setUint32(40, size, true);
  const samples = new Int16Array(file.buffer, 44);
  let at = 0;
  for (const part of parts) {
    samples.set(part, at);
    at += part.length;
  }
  return new Uint8Array(file.buffer);
}

/** The moment it begins, in the student's time, and six digits of chance. */
function newId() {
  const now = new Date();
  const two = (n: number) => `${n}`.padStart(2, "0");
  const day = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  return `${day}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}-${crypto.randomUUID().slice(0, 6)}`;
}

const ALWAYS = { always: true };
const addressOf = ({ id, language, dictation }: Recording, block: number) =>
  dictation ? url`/api/speech/recordings/${id}/${block}?language=${language}&dictation=1` : url`/api/speech/recordings/${id}/${block}?language=${language}`;
const send = (recording: Recording, block: number) => answered(platform.recordings.send(recording.id, block, addressOf(recording, block)));

/** Those being said, in this page; another page of the same browser knows them by their lock. */
const saying = new Set<string>();
const lockOf = (id: string) => `studyaid.recording.${id}`;

/** Opens the microphone. `onLevel`, ten times a second: the seconds there are, and the loudest of this moment, in dBFS (0 is
 * the most there is). `onOver`: it is as long as one may be, or the microphone stopped by itself. What it answers closes it,
 * and ends once all that was said is on this device. */
export async function record(
  of: Pick<Recording, "place" | "language" | "dictation">,
  { onLevel, onOver }: { onLevel: (seconds: number, db: number) => void; onOver: (full: boolean) => void },
): Promise<() => Promise<Recording>> {
  const { microphone, recordings } = platform;
  let recording: Recording = { ...of, id: newId(), blocks: 0, seconds: 0 };
  const { id } = recording;
  /** The blocks already cut, and the one being said: its samples, and how loud each of its frames is. */
  const whole: Int16Array[] = [];
  const block = new Int16Array((MOST_BLOCK_SECONDS + 1) * RECORDING_RATE);
  let used = 0;
  let power: number[] = [];
  let taken = 0;
  let loudest = 0;

  // One after another: what a block is now is never written over by what it was.
  let kept = Promise.resolve();
  const keep = (samples: Int16Array) => {
    recording = { ...recording, blocks: whole.length + 1, seconds: taken / RECORDING_RATE };
    const now = recording;
    const last = wav([samples]);
    kept = kept.then(() => recordings.keep(now, last));
    // Whoever ends it is told.
    kept.catch(() => {});
  };
  const cut = (samples: number) => {
    const ended = block.slice(0, samples);
    keep(ended);
    const [its, n] = [recording, whole.length];
    // What does not get there goes at the end, with the rest.
    void kept.then(() => send(its, n)).catch(() => {});
    whole.push(ended);
    block.copyWithin(0, samples, used);
    used -= samples;
    power = power.slice(samples / FRAME);
  };
  const look = () => {
    onLevel(taken / RECORDING_RATE, 20 * Math.log10(Math.max(loudest, 1) / 32_768));
    loudest = 0;
    const at = cutAt(power);
    if (at !== undefined) cut(at * FRAME);
    else if (power.length % KEEP === 0) keep(block.slice(0, used));
  };
  const take = (read: Int16Array) => {
    for (let at = 0; at < read.length && taken < MOST_SECONDS * RECORDING_RATE; ) {
      // Up to the end of the frame.
      const piece = read.subarray(at, at + FRAME - (used % FRAME));
      block.set(piece, used);
      used += piece.length;
      taken += piece.length;
      at += piece.length;
      if (used % FRAME) return;
      let sum = 0;
      for (const sample of block.subarray(used - FRAME, used)) {
        sum += (sample / 32_768) ** 2;
        loudest = Math.max(loudest, Math.abs(sample));
      }
      power.push(sum / FRAME);
      if (power.length % LOOK === 0) look();
      if (taken >= MOST_SECONDS * RECORDING_RATE) onOver(true);
    }
  };

  saying.add(id);
  let free = () => {};
  void navigator.locks?.request(lockOf(id), () => new Promise<void>((resolve) => (free = resolve)));
  const over = () => {
    saying.delete(id);
    free();
  };
  // At once, in the same touch: an iPhone opens it only so. Where nothing can be kept nobody speaks in vain.
  const opening = microphone.open(take, () => onOver(false));
  let close: () => Promise<void>;
  try {
    [close] = await Promise.all([opening, recordings.keep(recording)]);
  } catch (error) {
    void opening.then((close) => close(), () => {});
    void recordings.forget(id).catch(() => {});
    over();
    throw error;
  }
  return async () => {
    try {
      await close();
      if (taken < LEAST_SECONDS * RECORDING_RATE) {
        await recordings.forget(id);
        throw { code: "nothing_recorded" } satisfies Failure;
      }
      keep(block.slice(0, used));
      whole.push(block.slice(0, used));
      await kept;
      hearable(id, wav(whole));
      return recording;
    } finally {
      over();
    }
  };
}

/** The last ones, to hear oneself: in this page alone. */
const mine = new Map<string, string>();
function hearable(id: string, file: Uint8Array<ArrayBuffer>) {
  mine.set(id, URL.createObjectURL(new Blob([file], { type: "audio/wav" })));
  const [[oldest, src]] = mine;
  if (mine.size <= MINE_KEPT) return;
  URL.revokeObjectURL(src);
  mine.delete(oldest);
}
/** What `<audio>` takes to play it back, while it can. */
export const playbackOf = (id: string) => mine.get(id);

/** Sends what the server does not have of it, and answers what was heard; `null`: nobody can hear it yet. */
export async function heardIn(recording: Recording): Promise<Heard | null> {
  const { id, blocks } = recording;
  for (let block = 0; block < blocks; block++) await send(recording, block);
  const end = await request<RecordingEnd>("POST", url`/api/speech/recordings/${id}/end`, { blocks }, { ...ALWAYS, held: true });
  if ("missing" in end) throw failure({ code: "failed" });
  return end.heard;
}

let waiting: readonly Recording[] = [];
const listeners = new Set<() => void>();
const nowWait = (recordings: readonly Recording[]) => {
  waiting = recordings;
  listeners.forEach((tell) => tell());
};
const listen = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

/** The last one said at `place` whose words are not where they go. */
export const useWaiting = (place: string) => useSyncExternalStore(listen, () => waiting.findLast((one) => one.place === place));

/** It did not get there, or nobody could hear it. */
export const wait = (recording: Recording) => nowWait([...waiting.filter(({ id }) => id !== recording.id), recording]);

/** Its words are where they go. `instead`: of the others said there before it too. */
export async function used(recording: Recording, instead = false) {
  const over = (one: Recording) => one.id === recording.id || (instead && one.place === recording.place && one.id < recording.id);
  const gone = [recording, ...waiting.filter((one) => over(one) && one.id !== recording.id)];
  nowWait(waiting.filter((one) => !over(one)));
  for (const one of gone) await forget(one);
}

async function forget(recording: Recording) {
  if (recording.dictation) {
    // Said again, after a cut, its words would be written twice.
    await platform.recordings.keep({ ...recording, done: true });
    await request("DELETE", url`/api/speech/recordings/${recording.id}`, undefined, ALWAYS);
  }
  await platform.recordings.forget(recording.id);
}

let sending: Promise<void> | undefined;
/** What is left on this device goes up, and is heard; its words wait for the student where it was said. */
export const sendLeft = () =>
  (sending ??= left()
    .catch(() => {})
    .finally(() => (sending = undefined)));

async function left() {
  const held = (await navigator.locks?.query())?.held ?? [];
  const elsewhere = new Set(held.map(({ name }) => name));
  const all = (await platform.recordings.all()).filter(({ id }) => !saying.has(id) && !elsewhere.has(lockOf(id)));
  const said = all.filter(({ done, blocks }) => !done && blocks > 0);
  nowWait(said);
  for (const one of all.filter((one) => !said.includes(one))) await forget(one).catch(() => {});
  for (const one of said) await heardIn(one).catch(() => {});
}
