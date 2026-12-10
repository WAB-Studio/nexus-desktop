// The recorder card's choices and readings: windows to record, microphones and live levels from the core.
import { useCallback, useEffect, useState } from "react";
import {
  meetingMeter,
  meetingMicrophones,
  meetingSources,
  onLevel,
  stopMeetingMeter,
  type Level,
  type Microphone,
  type Source,
} from "../api/meetings";

/** The last level and the highest peak since the meter (re)started; `null` before any reading. */
export type Reading = { level: number | null; peak: number | null };
const EMPTY: Reading = { level: null, peak: null };

export function useLevels(processId: number | null, mic: string | null) {
  const [readings, setReadings] = useState<Record<Level["channel"], Reading>>({ app: EMPTY, mic: EMPTY });
  useEffect(() => {
    setReadings({ app: EMPTY, mic: EMPTY });
    meetingMeter(processId, mic).catch(() => {});
    const stop = onLevel(({ channel, rms, peak }) =>
      setReadings((now) => ({
        ...now,
        [channel]: { level: rms, peak: Math.max(now[channel].peak ?? peak, peak) },
      })),
    );
    return () => {
      stop.then((unlisten) => unlisten());
      stopMeetingMeter().catch(() => {});
    };
  }, [processId, mic]);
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

/** Choices that open again next time. */
export function useStored(key: string): [string | null, (value: string | null) => void] {
  const [value, setValue] = useState(() => localStorage.getItem(key));
  const set = (next: string | null) => {
    if (next === null) localStorage.removeItem(key);
    else localStorage.setItem(key, next);
    setValue(next);
  };
  return [value, set];
}
