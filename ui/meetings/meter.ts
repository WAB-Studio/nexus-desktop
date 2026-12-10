// The recorder card's choices and readings: windows to record, microphones and live levels from the core.
import { useCallback, useEffect, useState } from "react";
import {
  meetingMeter,
  meetingMicrophones,
  meetingSources,
  onLevel,
  stopMeetingMeter,
  type Level,
  type Mic,
  type Microphone,
  type Others,
  type Source,
} from "../api/meetings";

/**
 * One channel as Meeting Transcriber's meters show it, in dBFS of each block's peak: `level` the last block (the
 * bar), `loudest` the loudest since the meter (re)started (the marker), `said` the loudest of the last quarter
 * second (the words, which a single block would make flicker). `null` before any reading.
 */
export type Reading = { level: number | null; loudest: number | null; said: number | null };
const EMPTY: Reading = { level: null, loudest: null, said: null };
type Readings = Record<Level["channel"], Reading>;
/** How often the words under a meter change. */
const SAID_EVERY_MS = 250;

/**
 * Both channels' levels. While `meeting` records, what its channels write; before recording, `others` and `mic`
 * opened only to measure them (either may be `null`: nothing to measure).
 */
export function useLevels(meeting: string | null, others: Others | null, mic: Mic | null): Readings {
  const [readings, setReadings] = useState<Readings>({ app: EMPTY, mic: EMPTY });
  const measured = meeting ? "" : JSON.stringify([others, mic]);
  useEffect(() => {
    setReadings({ app: EMPTY, mic: EMPTY });
    let live = true;
    // The loudest block of the quarter second running now, per channel, and when it began.
    const heard: Record<string, { loudest: number; since: number }> = {};
    const stop = onLevel((level) => {
      if (level.meeting !== meeting) return;
      const { channel, peak } = level;
      const now = Date.now();
      const window = heard[channel] ?? { loudest: peak, since: now };
      window.loudest = Math.max(window.loudest, peak);
      heard[channel] = window;
      const said = now - window.since >= SAID_EVERY_MS ? window.loudest : null;
      if (said !== null) delete heard[channel];
      setReadings((was) => ({
        ...was,
        [channel]: {
          level: peak,
          loudest: Math.max(was[channel].loudest ?? peak, peak),
          said: said ?? was[channel].said ?? peak,
        },
      }));
    });
    // Listening first: the first levels aren't lost before the listener is in place.
    if (!meeting) stop.then(() => void (live && meetingMeter(others, mic).catch(() => {})));
    return () => {
      live = false;
      stop.then((unlisten) => unlisten());
      if (!meeting) stopMeetingMeter().catch(() => {});
    };
    // `measured` stands for `others` and `mic`, which are new objects on every render.
  }, [meeting, measured]);
  return readings;
}

/**
 * Programs and microphones, read again with `reload` (when a list is opened) and whenever the window comes back to
 * the front, so "Default" names the microphone Windows has as its default now.
 */
export function useDevices() {
  const [sources, setSources] = useState<Source[]>([]);
  const [mics, setMics] = useState<Microphone[]>([]);
  const reload = useCallback(() => {
    meetingSources().then((list) => setSources(list ?? []), () => {});
    meetingMicrophones().then((list) => setMics(list ?? []), () => {});
  }, []);
  useEffect(() => {
    reload();
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);
  return { sources, mics, reload };
}
