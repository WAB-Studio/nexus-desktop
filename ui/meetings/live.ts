// What the core says about the meetings followed now, kept up to date from its events.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "../i18n";
import {
  meetingCaptions,
  meetingsHistory,
  meetingsNow,
  onCaptionsChanged,
  onMeetingsNowChanged,
  type Caption,
  type CurrentMeeting,
  type PastMeeting,
} from "../api/meetings";

/** As long as the prompt window says "Saved, processing" after a recording ends (`SAVED_SHOWN_MS`). */
export const SAVED_SHOWN_MS = 5_000;

export function useNow(): CurrentMeeting[] {
  const [now, setNow] = useState<CurrentMeeting[]>([]);
  useEffect(() => {
    meetingsNow().then((list) => setNow(list ?? []), () => {});
    const stop = onMeetingsNowChanged(setNow);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);
  return now;
}

export function useCaptions(): Caption[] {
  const [captions, setCaptions] = useState<Caption[]>([]);
  useEffect(() => {
    meetingCaptions().then((list) => setCaptions(list ?? []), () => {});
    const stop = onCaptionsChanged(setCaptions);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);
  return captions;
}

/** The processed meetings, read again whenever `reload` changes; `null` while the first read runs. `readFor` is
 * the `reload` the list was read for: equal to it, the list is up to date. */
export function useHistory(reload: string): { past: PastMeeting[] | null; failed: boolean; readFor: string | null } {
  const [past, setPast] = useState<PastMeeting[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [readFor, setReadFor] = useState<string | null>(null);
  useEffect(() => {
    meetingsHistory().then(
      (list) => {
        setPast(list ?? []);
        setFailed(false);
        setReadFor(reload);
      },
      () => setFailed(true),
    );
  }, [reload]);
  return { past, failed, readFor };
}

/** The time now, once a second while `running`, for elapsed times. */
export function useClock(running: boolean): number {
  const [time, setTime] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    setTime(Date.now());
    const timer = setInterval(() => setTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return time;
}

/** The call app's name ("Zoom"), never its window's or tab's title; recorded by hand, what it records ("All system
 * audio", the program's name), and nothing once it stopped (R5-08: never "Other app"). */
export function useMeetingName() {
  const { t } = useTranslation();
  return (meeting: Pick<CurrentMeeting, "app"> & { stage?: CurrentMeeting["stage"] }): string | null => {
    if (meeting.app !== "other") return t(`meetings.apps.${meeting.app}`);
    const { stage } = meeting;
    if (stage?.kind !== "recording") return null;
    return stage.others.kind === "all" ? t("meetings.recorder.allAudio") : stage.others.name;
  };
}

export const isRecording = (meeting: CurrentMeeting) => meeting.stage.kind === "recording";

type Recording = Extract<CurrentMeeting["stage"], { kind: "recording" }>;

/** How long a recording has recorded at `now`, its pauses left out (it stands still while paused). */
export const elapsed = (stage: Recording, now: number) =>
  (stage.paused_at_ms ?? now) - stage.started_at_ms - stage.paused_ms;

/** `h:mm:ss` always, as Meeting Transcriber writes every moment and length: the one way Meetings does (R6-10). */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

/** A moment in local time as the UI language writes it ("10 dic 2026, 2:57" / "Dec 10, 2026, 2:57 AM"), inside
 * sentences only; a moment on its own is `isoStamp`. */
export const stamp = (ms: number) =>
  new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }).format(ms);

/** `2026-12-10 09:02`: a moment on its own, as Meeting Transcriber writes it, ISO and 24 h, in local time, in both
 * languages; the one date format of Meetings and the History, in mono (R6-13, R7-16). Sentences keep `stamp`. */
export function isoStamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
