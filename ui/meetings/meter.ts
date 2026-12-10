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

/** The last level and the highest peak since the meter (re)started; `null` before any reading. */
export type Reading = { level: number | null; peak: number | null };
const EMPTY: Reading = { level: null, peak: null };
type Readings = Record<Level["channel"], Reading>;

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
    const stop = onLevel((level) => {
      if (level.meeting !== meeting) return;
      const { channel, rms, peak } = level;
      setReadings((now) => ({
        ...now,
        [channel]: { level: rms, peak: Math.max(now[channel].peak ?? peak, peak) },
      }));
    });
    // Listening first: the first levels aren't lost before the listener is in place.
    if (!meeting) stop.then(() => live && meetingMeter(others, mic).catch(() => {}));
    return () => {
      live = false;
      stop.then((unlisten) => unlisten());
      if (!meeting) stopMeetingMeter().catch(() => {});
    };
    // `measured` stands for `others` and `mic`, which are new objects on every render.
  }, [meeting, measured]);
  return readings;
}

/** Windows and microphones, read again with `reload` (when a list is opened). */
export function useDevices() {
  const [sources, setSources] = useState<Source[]>([]);
  const [mics, setMics] = useState<Microphone[]>([]);
  const reload = useCallback(() => {
    meetingSources().then((list) => setSources(list ?? []), () => {});
    meetingMicrophones().then((list) => setMics(list ?? []), () => {});
  }, []);
  useEffect(reload, [reload]);
  return { sources, mics, reload };
}
