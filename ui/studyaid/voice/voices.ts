// The voices studyAid speaks with on this PC: Qwen's where it is installed (Settings › Voice), else Piper's, those of the
// languages the student learns. Piper's come by themselves, and Windows' own speak meanwhile.
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Curriculum } from "studyaid-client/api";
import { qwenVoicesOf } from "studyaid-client/qwen-voices";
import { VOICES, voicesOf } from "studyaid-client/voices";
import { askVoices, onVoices, prepareVoice } from "../../api/studyaidVoice";
import { api, keys } from "../data/client";
import { follow } from "../data/follow";
import type { Voices } from "../platform";

const KEY = ["voices"];

/** Those of what the courses teach, the ones under way first; and of each language its first voice before the others,
 * which only tell people apart. */
export function voicesFor({ tracks }: Curriculum): string[] {
  const languages = tracks.toSorted((a, b) => Number(b.active) - Number(a.active)).map(({ targetLanguage }) => voicesOf(targetLanguage ?? ""));
  return [...new Set([...languages.flatMap((names) => names.slice(0, 1)), ...languages.flat()])];
}

const ask = (names: string[]) => askVoices(names.map((name) => VOICES[name]));

/** Once, above every screen: asks for them, and again when the courses teach another language. */
export function useVoicesNews() {
  const queries = useQueryClient();
  const { data } = useQuery({ queryKey: keys.curriculum, queryFn: api.curriculum, select: voicesFor });
  useEffect(() => {
    if (!data) return;
    return follow(() => ask(data), onVoices, (voices) => queries.setQueryData(KEY, voices));
  }, [data, queries]);
}

/** What is open is in `language`: the first thing heard in it does not wait for the voice to start. */
export function usePreparedVoice(language: string | null | undefined) {
  const speaks = !!language && qwenVoicesOf(language).length > 0;
  useEffect(() => {
    if (speaks) void prepareVoice();
  }, [speaks]);
}

/** The ones that did not come. */
export async function askAgain(queries: QueryClient) {
  const curriculum = queries.getQueryData<Curriculum>(keys.curriculum);
  if (curriculum) await ask(voicesFor(curriculum)).catch(() => {});
}

const useStanding = () => useQuery<Voices>({ queryKey: KEY, enabled: false }).data;

/** Qwen speaks on this PC now, or may. */
export function useQwen() {
  const voices = useStanding();
  return !!(voices?.qwen || voices?.ahead);
}

/** How a language's voices stand: `percent`, of the one that comes now. `undefined` when they are here or it is not known yet. */
export function useVoices(language: string): { state: "none" | "failed" | "coming"; percent?: number } | undefined {
  const data = useStanding();
  const names = voicesOf(language);
  // Where Piper has none, what Qwen made ahead is all there is.
  if ((data?.qwen || (data?.ahead && !names.length)) && qwenVoicesOf(language).length) return;
  if (!names.length) return { state: "none" };
  if (!data?.missing.some((name) => names.includes(name))) return;
  if (data.failed && !data.downloading) return { state: "failed" };
  return { state: "coming", percent: data.downloading && names.includes(data.downloading.voice) ? data.downloading.percent : undefined };
}
