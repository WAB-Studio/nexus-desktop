// Whether Nexus can write down what the student says: it needs one of its Whisper models on this PC.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { onDictation } from "../../api/dictation";
import { settings } from "../../api/settings";

type Whisper = "here" | "coming" | "missing";
const KEY = ["whisper"];

const read = async (): Promise<Whisper> => ((await settings()).whisperModels.some(({ downloaded }) => downloaded) ? "here" : "missing");

/** `undefined` while it is asked. */
export const useWhisper = () => useQuery({ queryKey: KEY, queryFn: read, staleTime: "static" }).data;

/** Once, above every screen: a download goes on whatever shows. */
export function useWhisperNews() {
  const queries = useQueryClient();
  useEffect(() => {
    const listening = onDictation(({ state }) => {
      // Another model may be here already: only without one does it matter that this one comes.
      if (state === "downloading") queries.setQueryData<Whisper>(KEY, (now) => (now === "here" ? now : "coming"));
      else if (["ready", "cancelled", "failed"].includes(state)) read().then((now) => queries.setQueryData(KEY, now), () => {});
    });
    return () => {
      listening.then((stop) => stop());
    };
  }, [queries]);
}
