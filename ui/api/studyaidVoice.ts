// studyAid's voice, both ways, on this PC: the door to `commands/studyaid_voice.rs`. Types mirror Rust's.
import { listen } from "@tauri-apps/api/event";
import type { RecordingCredit } from "studyaid-client/bank";
import { WHISPER_PROMPTS, type KeptRecording } from "studyaid-client/recordings";
import type { Voice } from "studyaid-client/voices";
import i18n from "../studyaid/i18n";
import type { WhisperGpuUpdate } from "./dictation";
import { errorCode, errorDetail } from "./errors";
import { invoke } from "./invoke";
import { ApiError, failure, soundUrl, type Failure, type Url } from "./studyaid";

/** Its `VoiceError`s of its own, by the text that says each; any other is the server's. */
const WHY: Record<string, string> = {
  no_model: "unsupported",
  model_downloading: "downloading",
  microphone: "error.audio-capture",
  microphone_denied: "error.not-allowed",
  microphone_in_use: "error.in-use",
  nothing_recorded: "error.no-speech",
  not_recording: "error.other",
  transcription: "error.other",
};
/** What Windows answers when its privacy settings keep the microphone from Nexus. */
const DENIED = "80070005";

function whyNot(error: unknown): ApiError {
  let code = errorCode(error);
  if (code === "microphone" && errorDetail(error)?.includes(DENIED)) code = "microphone_denied";
  return code in WHY ? new ApiError(code, i18n.t(`dictation.${WHY[code]}`, { ns: "settings", code })) : failure(error);
}
const call = <T>(command: string, args?: Record<string, unknown>) =>
  invoke<T>(command, args).catch((error: Failure) => {
    throw whyNot(error);
  });

/** Answers once the microphone records. */
export const startRecording = () => call<void>("studyaid_start_recording");
/** The text heard; the recording is dropped. `language`: BCP-47. */
export const stopDictation = (language: string) => call<string>("studyaid_stop_dictation", { language });
/** A recording the server keeps, with what was heard in it. One it could not get (the error is not of `WHY`) waits in the
 * core: asked again, it is sent again. `path` plays it back until the next one. */
export const stopRecording = (language: string) => 
  call<KeptRecording & { path: string }>("studyaid_stop_recording", { language, prompt: WHISPER_PROMPTS[language.split("-")[0]] });
export const waitsInTheCore = ({ code }: ApiError) => !(code in WHY);

/** Ten times a second while it records. */
export interface Level {
  /** Since it started. */
  seconds: number;
  /** The loudest of this moment, in dBFS: 0 is the most there is. */
  db: number;
  /** It has as much as it takes: it waits to be stopped. */
  full: boolean;
}
export const onLevel = (handler: (level: Level) => void) => listen<Level>("studyaid-recording", (event) => handler(event.payload));
/** How much of a long recording is written down, 0 to 100. A short one says nothing. */
export const onHearing = (handler: (percent: number) => void) => listen<number>("studyaid-hearing", (event) => handler(event.payload));

/** The sound of what the server answers with something to say, for `<audio>`, and whom to thank when a person speaks in it. It
 * rejects without its voice on this PC. */
export const saying = async ({ path, shape }: Url, body: unknown) => {
  const args = { request: { method: "POST", path, body } };
  const said = await invoke<{ path: string; credit: RecordingCredit | null }>("studyaid_say", args, undefined, { name: `say ${shape}` });
  return { src: soundUrl(said.path), credit: said.credit };
};

/** How the voices asked for stand on this PC. */
export interface Voices {
  /** Qwen speaks here, in the languages it has a voice for; the rest is Piper's. */
  qwen: boolean;
  /** Qwen is too slow here to wait for: it says only what is new, as soon as it is written, and Piper the rest. */
  ahead: boolean;
  /** Not here yet, in the order they come. */
  missing: string[];
  downloading: { voice: string; percent: number } | null;
  /** The last try left some without coming: asking again tries again. */
  failed: boolean;
}

/** `voices`: every one the student's languages have, in the order they should come. What is not here starts to come. */
export const askVoices = (voices: Voice[]) => call<Voices>("studyaid_voices", { voices });
/** Something that will be heard is open: Qwen starts now, and not at the first press. */
export const prepareVoice = () => invoke<void>("studyaid_prepare_voice").catch(() => {});
export const onVoices = (handler: (voices: Voices) => void) => listen<Voices>("studyaid-voices", (event) => handler(event.payload));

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
