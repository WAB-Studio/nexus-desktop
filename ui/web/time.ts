// The exercise's active time, from a page: it counts from one report to the next, never past three minutes after the last
// one, and tells the server every 30 s. As the core's (`modules/studyaid/active_time.rs`).
import { MAX_HEARTBEAT_SECONDS, type ActivityRecorded } from "studyaid-client/api";
import { url } from "../studyaid/data/server";
import type { ActiveTime, Saving, Server } from "../studyaid/platform";

const IDLE_MS = 3 * 60_000;
const SEND_MS = 30_000;

/** The student at an exercise. */
interface Stay {
  exerciseId: string;
  /** What the server has. */
  recorded: number;
  /** From when it does not, and the last report. */
  from: number;
  reported: number;
}

export function webTime(request: Server["request"]): Pick<Saving, "active" | "away" | "onTime"> & { send: () => Promise<void> } {
  const listeners = new Set<(time: ActiveTime) => void>();
  let stay: Stay | null = null;

  const upTo = ({ reported }: Stay) => Math.min(Date.now(), reported + IDLE_MS);
  const tell = ({ exerciseId, recorded, from }: Stay, since: number | null) =>
    listeners.forEach((listener) => listener({ exerciseId, seconds: recorded + (since === null ? 0 : (since - from) / 1000), since }));

  /** What did not get there is counted again with the next one. */
  async function send(of = stay) {
    if (!of) return;
    const seconds = Math.min(Math.floor((upTo(of) - of.from) / 1000), MAX_HEARTBEAT_SECONDS);
    if (seconds < 1) return;
    of.from += seconds * 1000;
    try {
      const { activeSeconds } = await request<ActivityRecorded>("POST", url`/api/exercises/${of.exerciseId}/activity`, { seconds, now: of === stay }, { quiet: true });
      of.recorded = activeSeconds;
      if (of === stay) tell(of, of.from);
    } catch {
      of.from -= seconds * 1000;
    }
  }

  async function end() {
    const ended = stay;
    if (!ended) return;
    await send();
    if (stay !== ended) return;
    stay = null;
    tell(ended, null);
  }

  setInterval(() => void (stay && Date.now() > stay.reported + IDLE_MS ? end() : send()), SEND_MS);

  return {
    async active(exerciseId, recorded) {
      const now = Date.now();
      if (stay && stay.exerciseId === exerciseId) {
        // Back from being idle: what was between does not count.
        if (now > stay.reported + IDLE_MS) stay.from += now - upTo(stay);
        stay.reported = now;
        return;
      }
      if (stay) void send(stay);
      stay = { exerciseId, recorded, from: now, reported: now };
      tell(stay, now);
    },
    async away(exerciseId) {
      if (stay?.exerciseId === exerciseId) await end();
    },
    onTime: async (handler) => {
      listeners.add(handler);
      return () => void listeners.delete(handler);
    },
    send: () => send(),
  };
}
