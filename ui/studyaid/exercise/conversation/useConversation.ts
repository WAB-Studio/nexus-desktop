import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, keys } from "../../data/client";
import { useFlow } from "../../data/flow";
import { stopSound } from "../../voice/sound";
import { useExercise } from "../contracts";
import { useLineVoice } from "./PartnerLine";

/** While a turn that is not run here is answered (another computer's, or one Nexus lost on closing). */
const ELSEWHERE_MS = 2_000;

/** What was said, the turn that runs, and sending one. */
export function useConversation() {
  const { detail, prepareTurn } = useExercise();
  const { id } = detail.exercise;
  const queries = useQueryClient();
  const queryKey = keys.conversation(id);
  const refresh = () => queries.invalidateQueries({ queryKey });
  const { live, running, error, start } = useFlow(["conversation-turn"], {
    mine: ({ exerciseId }) => exerciseId === id,
    initial: "",
    reduce: (reply, { event, data }) => (event === "delta" ? reply + data.text : event === "done" ? data.text : reply),
    onEnd: refresh,
  });
  const state = useQuery({
    queryKey,
    queryFn: () => api.conversation(id),
    refetchOnMount: "always",
    refetchInterval: ({ state }) => (state.data?.busy && !running ? ELSEWHERE_MS : false),
  });
  const { language = "en", turns = [] } = state.data ?? {};

  const say = useLineVoice(language);
  // A line that comes while this is on screen is said by itself, once: those already here wait to be asked for.
  const said = useRef<string>(undefined);
  const last = state.data && (turns.findLast(({ role }) => role === "partner") ?? { ts: "", text: "" });
  useEffect(() => {
    if (!last) return;
    if (said.current !== undefined && said.current !== last.ts) void say(last.text);
    said.current = last.ts;
  });
  useEffect(() => stopSound, []);

  // Said here, until the server's turns have it.
  const [sent, setSent] = useState<{ heard: string; after: number } | null>(null);
  const [unsaved, setUnsaved] = useState<Error | null>(null);
  return {
    state,
    language,
    turns,
    sent: running && sent?.after === turns.length ? sent.heard : null,
    reply: live,
    busy: running || !!state.data?.busy,
    error: unsaved ?? error,
    send: async (heard: string, spoken: { recordings: string[]; seconds: number }) => {
      setUnsaved(null);
      setSent({ heard, after: turns.length });
      try {
        // With the drawing as it is now, in an exercise that has one.
        return await start("conversation-turn", { exerciseId: id, spoken, ...(await prepareTurn()) });
      } catch (error) {
        setUnsaved(error as Error);
        return false;
      }
    },
  };
}
