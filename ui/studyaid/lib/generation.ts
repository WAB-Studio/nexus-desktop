import type { GenerationJob, GenerationSnapshot } from "studyaid-client/api";

/** Unfinished jobs against the queue's capacity. */
export function queueFull(g: GenerationSnapshot | undefined): boolean {
  if (!g) return false;
  return g.running.length + g.queued.length >= g.max;
}

/** The resolved track once the job has started; what was asked for until then (always a track). */
export const jobTrack = (j: GenerationJob) => j.track ?? j.requestedTrack;
