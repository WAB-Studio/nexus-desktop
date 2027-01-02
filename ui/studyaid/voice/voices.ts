// What can be said and heard for the student now: by any of the computers there, theirs or lent to them, which the server
// says (`Status.can`), and what is on its way to this one.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { qwenVoicesOf } from "studyaid-client/qwen-voices";
import { voicesOf } from "studyaid-client/voices";
import { api } from "../data/client";
import { useStatus } from "../data/status";
import { platform, type Coming } from "../platform";

const KEY = ["coming"];

/** Once, above every screen. */
export function useComingNews() {
  const queries = useQueryClient();
  useEffect(() => {
    const listening = platform.standing?.onChange((coming) => queries.setQueryData(KEY, coming));
    return () => void listening?.then((stop) => stop());
  }, [queries]);
}

const useComing = () => useQuery<Coming>({ queryKey: KEY, queryFn: () => platform.standing!.now(), enabled: !!platform.standing }).data;
const useCan = () => useStatus().data?.can;

/** Whether what the student says can be written down. `undefined` while it is not known, as with no computer there. */
export function useHears(): "here" | "coming" | "missing" | undefined {
  const can = useCan();
  const coming = useComing();
  if (!can) return;
  return can.hears ? "here" : coming?.whisper ? "coming" : "missing";
}

/** What is open is in `language`: the first thing heard in it does not wait for the voice to start. */
export function usePreparedVoice(language: string | null | undefined) {
  const speaks = !!language && qwenVoicesOf(language).length > 0;
  useEffect(() => {
    if (speaks) void api.prepare(["say"]).catch(() => {});
  }, [speaks]);
}

/** How a language's voices stand: `percent`, of the one that comes now. `undefined` when they are there or it is not known. */
export function useVoices(language: string): { state: "none" | "failed" | "coming"; percent?: number } | undefined {
  const can = useCan();
  const coming = useComing();
  const names = voicesOf(language);
  // Where Piper has none, what a processor said ahead is all there is.
  if (qwenVoicesOf(language).length && (can?.qwen === "card" || (can?.qwen && !names.length))) return;
  if (!names.length) return { state: "none" };
  if (!can || names.every((name) => can.piper.includes(name))) return;
  const voice = coming?.voice;
  if (coming?.failed && !voice) return { state: "failed" };
  return { state: "coming", percent: voice && names.includes(voice.voice) ? voice.percent : undefined };
}
