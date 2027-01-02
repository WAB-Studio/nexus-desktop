// studyAid's microphone and voices on this PC, and what the student says until the server has it: the door to
// `commands/studyaid_voice.rs`. Types mirror Rust's.
import { Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { LendingCode } from "studyaid-client/lending";
import type { Coming, Microphone, Recording, Recordings, Standing } from "../studyaid/platform";
import type { WhisperGpuUpdate } from "./dictation";
import { invoke } from "./invoke";

export const microphone: Microphone = {
  async open(take, ended) {
    let over = () => {};
    const last = new Promise<void>((resolve) => (over = resolve));
    let open = false;
    const samples = new Channel<ArrayBuffer>((read) => {
      if (read.byteLength) return take(new Int16Array(read));
      over();
      if (open) ended();
    });
    await invoke("studyaid_open_microphone", { take: samples });
    open = true;
    return async () => {
      open = false;
      await invoke("studyaid_close_microphone");
      await last;
    };
  },
};

/** Every two seconds while it is said: only a failure is in the journey. */
const QUIET = { quiet: true };

/** As JSON that a header takes. */
const ascii = (value: object) => JSON.stringify(value).replace(/[\u0080-\uffff]/g, (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`);

export const recordings: Recordings = {
  all: () => invoke<Recording[]>("studyaid_recordings"),
  keep: (recording, last = new Uint8Array()) => invoke("studyaid_keep_recording", last, { headers: { recording: ascii(recording) } }, QUIET),
  send: (recording, block, { path }) => invoke("studyaid_send_block", { recording, block, path }),
  forget: (recording) => invoke("studyaid_drop_recording", { recording }),
};

export const standing: Standing = {
  now: () => invoke<Coming>("studyaid_coming"),
  onChange: (handler) => listen<Coming>("studyaid-coming", (event) => handler(event.payload)),
  again: () => invoke("studyaid_fetch_voices"),
};

/** A code that lends this PC to whoever types it. */
export const lendingCode = () => invoke<LendingCode>("studyaid_lending_code");

/** Qwen in Settings › Voice. Mirrors `modules::studyaid::qwen::QwenView`. */
export interface Qwen {
  /** The graphics card's name, `null` when this PC has none with room for it. */
  gpu: string | null;
  /** The seconds to wait for each one of speech, on a processor that is slow for it. */
  slow: number | null;
  /** On the processor, it may take all of it. */
  full: boolean;
  /** The memory that must be free for it, in GB, when there is less. */
  lacksGb: number | null;
  /** This PC will never have it. */
  never: boolean;
  /** What is still to download. */
  sizeMb: number;
  installed: boolean;
  /** Piper was not chosen: it speaks once it is installed. */
  chosen: boolean;
  /** Why Piper speaks for the rest of the session; choosing Qwen again tries again. */
  failure: string | null;
  /** The percent of the download under way. */
  downloading: number | null;
}

export const qwen = () => invoke<Qwen>("studyaid_qwen");
/** Qwen, or else Piper. */
export const chooseQwen = (chosen: boolean) => invoke<void>("choose_studyaid_qwen", { chosen });
/** `full`: on the processor, as fast as it can, from the next sound; else out of the way. */
export const setQwenFull = (full: boolean) => invoke<void>("set_studyaid_qwen_full", { full });
/** Downloads what it needs, then it speaks. What came whole stays when it is cancelled. */
export const downloadQwen = () => invoke<void>("download_studyaid_qwen");
export const cancelQwen = () => invoke<void>("cancel_studyaid_qwen");
/** Its files deleted: Piper speaks. */
export const removeQwen = () => invoke<void>("remove_studyaid_qwen");
export const onQwen = (handler: (update: WhisperGpuUpdate) => void) =>
  listen<WhisperGpuUpdate>("studyaid-qwen-changed", (event) => handler(event.payload));
