import type { GenerationJob, GenerationSnapshot } from "studyaid-client/api";
import { ApiError } from "../../api/studyaid";

/** Unfinished jobs against the queue's capacity. */
export function queueFull(g: GenerationSnapshot | undefined): boolean {
  if (!g) return false;
  return g.running.length + g.queued.length >= g.max;
}

/** A real failure of a generate request: a 409 (its track already has an exercise ready) is an info. */
export const generateFailed = (e: Error | null) => !!e && !(e instanceof ApiError && e.status === 409);

/** The resolved track once the job has started; what was asked for until then (always a track). */
export const jobTrack = (j: GenerationJob) => j.track ?? j.requestedTrack;
