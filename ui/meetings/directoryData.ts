// A Meetings settings › People and labels list (projects or types) with its counts, read again whenever the meetings change.
import { useEffect, useState } from "react";
import { onMeetingsHistoryChanged, onMeetingsNowChanged } from "../api/meetings";
import { useRefusal } from "./refusal";

export type Run = (call: () => Promise<unknown>) => Promise<unknown>;

export function useDirectoryList<T>(read: () => Promise<T[]>) {
  const refusal = useRefusal();
  const [list, setList] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () =>
    read().then(setList, (e) => {
      setList((now) => now ?? []);
      setError(refusal(e));
    });
  useEffect(() => {
    load();
    // Read once, the counts went stale: a meeting labelled while this page was open (by its summary, from another
    // window) still counted 0 here.
    const stops = [onMeetingsHistoryChanged(load), onMeetingsNowChanged(load)];
    return () => stops.forEach((stop) => stop.then((unlisten) => unlisten()));
  }, []);
  const run: Run = (call) =>
    call().then(
      () => {
        setError(null);
        load();
      },
      (e) => setError(refusal(e)),
    );
  return { list, error, run };
}
