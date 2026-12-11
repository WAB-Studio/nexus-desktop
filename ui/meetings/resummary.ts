// "Summarise again" and the summary shown: the detail's ⋯ menu starts and stops it, the side card shows its state.
import { useEffect, useRef, useState } from "react";
import {
  showMeetingSummary,
  stopMeetingSummary,
  summariseMeetingAgain,
  type PastMeeting,
  type Renoted,
} from "../api/meetings";

type Run = (call: () => Promise<unknown>, then?: () => void) => void;

export type Resummary = ReturnType<typeof useResummary>;

export function useResummary(meeting: PastMeeting | null, run: Run, onChanged: () => void) {
  const [renoted, setRenoted] = useState<Renoted | null>(null);
  const [working, setWorking] = useState(false);
  // Stopped by the person: the run's "stopped" answer is no error to show (R5-26).
  const stopped = useRef(false);
  useEffect(() => {
    setRenoted(null);
    setWorking(false);
  }, [meeting?.id]);
  // The note that waited for Nodex reached it: the line saying it waits goes (R5-25).
  useEffect(() => {
    if (!meeting?.note_waiting) setRenoted((now) => (now === "waiting" ? null : now));
  }, [meeting?.note_waiting]);

  const again = () => {
    if (!meeting) return;
    setWorking(true);
    setRenoted(null);
    stopped.current = false;
    run(
      () =>
        summariseMeetingAgain(meeting.id)
          .then(setRenoted, (e) => {
            if (!stopped.current) throw e;
          })
          .finally(() => setWorking(false)),
      onChanged,
    );
  };
  const stop = () => {
    if (!meeting) return;
    stopped.current = true;
    stopMeetingSummary(meeting.id).catch(() => {});
  };
  const show = (summary: string) => {
    if (!meeting) return;
    run(async () => {
      setRenoted(null);
      setRenoted(await showMeetingSummary(meeting.id, summary));
    }, onChanged);
  };
  return { working, renoted, again, stop, show };
}
