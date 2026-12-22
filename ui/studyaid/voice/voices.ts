// The voices studyAid speaks with on this PC, those of the languages the student learns: they come by themselves, and
// Windows' own speak meanwhile.
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Curriculum } from "studyaid-client/api";
import { VOICES, voicesOf } from "studyaid-client/voices";
import { askVoices, onVoices, type Voices } from "../../api/studyaidVoice";
import { useCurriculum } from "../curriculum/useCurriculum";
import { keys } from "../data/client";
import { follow } from "../data/follow";

const KEY = ["voices"];

/** The first voice of each language before the others, which only tell people apart. */
export function inOrder(languages: string[]) {
  const names = languages.map(voicesOf);
  return [...new Set([...names.flatMap((of) => of.slice(0, 1)), ...names.flat()])].map((name) => VOICES[name]);
}

/** What the courses teach, those under way first. */
const learned = ({ tracks }: Curriculum) =>
  tracks.toSorted((a, b) => Number(b.active) - Number(a.active)).flatMap(({ targetLanguage }) => targetLanguage ?? []);

/** Once, above every screen: asks for them, and again when the courses teach another language. */
export function useVoicesNews() {
  const queries = useQueryClient();
  const { data } = useCurriculum();
  const languages = data && learned(data).join();
  useEffect(() => {
    if (!languages) return;
    return follow(() => askVoices(inOrder(languages.split(","))), onVoices, (voices) => queries.setQueryData(KEY, voices));
  }, [languages, queries]);
}

/** How a language's voices stand: `percent`, of the one that comes now. `undefined` when they are here or it is not known yet. */
export function useVoices(language: string): { state: "none" | "failed" | "coming"; percent?: number } | undefined {
  const { data } = useQuery<Voices>({ queryKey: KEY, enabled: false });
  const names = voicesOf(language);
  if (!names.length) return { state: "none" };
  if (!data?.missing.some((name) => names.includes(name))) return;
  if (data.failed && !data.downloading) return { state: "failed" };
  return { state: "coming", percent: data.downloading && names.includes(data.downloading.voice) ? data.downloading.percent : undefined };
}

/** The ones that did not come. */
export async function askAgain(queries: QueryClient) {
  const curriculum = queries.getQueryData<Curriculum>(keys.curriculum);
  if (curriculum) await askVoices(inOrder(learned(curriculum))).catch(() => {});
}
