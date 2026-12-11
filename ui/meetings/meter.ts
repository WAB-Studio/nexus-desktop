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
 * One channel as Meeting Transcriber's meters show it, in dBFS of each block's peak: `level` the loudest block since the
 * last render (the bar), `said` the loudest of the last quarter second (the words, which a single block would make flicker). `null`
 * before any reading.
 */
export type Reading = { level: number | null; said: number | null };
const EMPTY: Reading = { level: null, said: null };
type Readings = Record<Level["channel"], Reading>;
/** How often the words under a meter change. */
const SAID_EVERY_MS = 250;
/** At most one render per ~30 fps frame for both channels (levels come ~33 a second per channel). */
const FLUSH_MS = 1000 / 30;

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
    // The loudest peak (and the last words) since the last render, per channel: levels that arrive between two
    // renders are kept as their maximum, never dropped, so a short transient always reaches the bar.
    const pending: Partial<Readings> = {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    let flushed = 0;
    const flush = () => {
      timer = undefined;
      flushed = Date.now();
      const batch = { ...pending };
      for (const channel of Object.keys(pending)) delete pending[channel as Level["channel"]];
      setReadings((was) => {
        const next = { ...was };
        for (const [channel, { level, said }] of Object.entries(batch) as [Level["channel"], Reading][])
          next[channel] = { level, said: said ?? was[channel].said ?? level };
        return next;
      });
    };
    const stop = onLevel((level) => {
      if (level.meeting !== meeting) return;
      const { channel, peak } = level;
      const now = Date.now();
      const window = heard[channel] ?? { loudest: peak, since: now };
      window.loudest = Math.max(window.loudest, peak);
      heard[channel] = window;
      const said = now - window.since >= SAID_EVERY_MS ? window.loudest : null;
      if (said !== null) delete heard[channel];
      const was = pending[channel];
      pending[channel] = { level: Math.max(was?.level ?? peak, peak), said: said ?? was?.said ?? null };
      timer ??= setTimeout(flush, Math.max(0, FLUSH_MS - (now - flushed)));
    });
    // Listening first: the first levels aren't lost before the listener is in place.
    if (!meeting) stop.then(() => void (live && meetingMeter(others, mic).catch(() => {})));
    return () => {
      live = false;
      clearTimeout(timer);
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
