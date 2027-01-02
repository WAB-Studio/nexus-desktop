// The browser's microphone. Tried on an iPhone and an Android, as the order things are done in here
// (docs/plans/nexus-web.md of studyAid, section 7).
import { RECORDING_RATE } from "studyaid-client/recordings";
import type { Failure, Microphone } from "../studyaid/platform";
import worklet from "./microphone.worklet.js?url";
import { resampler } from "./resample";

/** An audio thread that does not answer is not waited for. */
const LAST_MS = 1_000;

/** Only iPhones have it: while it records, what sounds goes to the earpiece, and low. */
const session = (type: "play-and-record" | "playback") => {
  const { audioSession } = navigator as { audioSession?: { type: string } };
  if (audioSession) audioSession.type = type;
};

export const microphone: Microphone = {
  async open(take, ended) {
    session("play-and-record");
    // In the touch, before anything is waited for: an iPhone leaves it suspended otherwise.
    const context = new AudioContext();
    const resumed = context.resume();
    let track: MediaStreamTrack | undefined;
    const release = async () => {
      context.onstatechange = null;
      track?.stop();
      await context.close();
      session("playback");
    };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      [track] = stream.getAudioTracks();
      await context.audioWorklet.addModule(worklet);
      await resumed;
      const node = new AudioWorkletNode(context, "microphone", { channelCount: 1, channelCountMode: "explicit" });
      const resample = resampler(context.sampleRate, RECORDING_RATE);
      let over = () => {};
      const last = new Promise<void>((resolve) => (over = resolve));
      node.port.onmessage = ({ data }: MessageEvent<Float32Array | null>) => (data ? take(resample(data)) : over());
      // What it gives out is silence, but one that leads nowhere some browsers do not run.
      context.createMediaStreamSource(stream).connect(node).connect(context.destination);
      track.onended = ended;
      context.onstatechange = () => context.state !== "running" && ended();
      return async () => {
        node.port.postMessage(null);
        await Promise.race([last, new Promise((resolve) => setTimeout(resolve, LAST_MS))]);
        await release();
      };
    } catch (error) {
      await release();
      throw { code: (error as Error).name === "NotAllowedError" ? "microphone_denied" : "microphone" } satisfies Failure;
    }
  },
};
