// studyAid's voice, both ways, on this PC: the door to `commands/studyaid_voice.rs`. Types mirror Rust's.
import { listen } from "@tauri-apps/api/event";
import { WHISPER_PROMPTS, type KeptRecording } from "studyaid-client/recordings";
import type { Voice } from "studyaid-client/voices";
import i18n from "../studyaid/i18n";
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

/** The sound of what the server answers with something to say, for `<audio>`. It rejects without its voice on this PC. */
export const saying = async ({ path, shape }: Url, body: unknown) =>
  soundUrl(
    (await invoke<{ path: string }>("studyaid_say", { request: { method: "POST", path, body } }, undefined, { name: `say ${shape}` })).path,
  );

/** How the voices asked for stand on this PC. */
export interface Voices {
  /** Not here yet, in the order they come. */
  missing: string[];
  downloading: { voice: string; percent: number } | null;
  /** The last try left some without coming: asking again tries again. */
  failed: boolean;
}

/** `voices`: every one the student's languages have, in the order they should come. What is not here starts to come. */
export const askVoices = (voices: Voice[]) => call<Voices>("studyaid_voices", { voices });
export const onVoices = (handler: (voices: Voices) => void) => listen<Voices>("studyaid-voices", (event) => handler(event.payload));
