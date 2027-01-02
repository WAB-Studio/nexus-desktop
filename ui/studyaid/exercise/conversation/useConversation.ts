import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, keys } from "../../data/client";
import { useFlow } from "../../data/flows";
import { stopSound } from "../../voice/sound";
import type { spokenOf } from "../../voice/Take";
import { useExercise } from "../contracts";
import { usePartnerVoice } from "./usePartnerVoice";

/** While the server says that a turn is answered and none is seen to run: it has just ended. */
const ENDING_MS = 2_000;

/** What was said, the turn that runs, and sending one or asking again for the answer that did not come. */
export function useConversation() {
  const { detail, closed, prepareTurn } = useExercise();
  const { id } = detail.exercise;
  const queries = useQueryClient();
  const queryKey = keys.conversation(id);
  // The exercise too: what was said is an answer.
  const refresh = () => Promise.all([queryKey, keys.exercise(id)].map((queryKey) => queries.invalidateQueries({ queryKey, exact: true })));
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
    refetchInterval: ({ state }) => (state.data?.busy && !running ? ENDING_MS : false),
  });
  const { language = "en", turns = [], phrases = [] } = state.data ?? {};

  const voice = usePartnerVoice(language);
  // A line that comes while this is on screen is said by itself, once, and so is the one that opens the conversation: the
  // others already here wait to be asked for.
  const said = useRef<string>(undefined);
  const last = state.data && (turns.findLast(({ role }) => role === "partner") ?? { ts: "", text: "" });
  useEffect(() => {
    if (!last) return;
    const opening = said.current === undefined && turns.length === 1 && !closed;
    if (last.text && (opening || (said.current !== undefined && said.current !== last.ts))) void voice.play(last);
    said.current = last.ts;
  });
  useEffect(() => stopSound, []);

  // Said here, until the server's turns have it.
  const [sent, setSent] = useState<{ heard: string; after: number } | null>(null);
  const [unsaved, setUnsaved] = useState<Error | null>(null);
  const busy = running || !!state.data?.busy;
  /** `spoken`: what was said now; without it, what was said before is asked again. */
  const turn = async (spoken?: ReturnType<typeof spokenOf>) => {
    setUnsaved(null);
    try {
      // With the drawing as it is now, in an exercise that has one.
      return await start("conversation-turn", { exerciseId: id, spoken, ...(await prepareTurn()) });
    } catch (error) {
      setUnsaved(error as Error);
      return false;
    }
  };
  return {
    state,
    language,
    turns,
    phrases,
    sent: running && sent?.after === turns.length ? sent.heard : null,
    reply: live,
    busy,
    error: unsaved ?? error,
    /** The computer went, or its Claude failed: what the student said is there, and nobody answered it. */
    unanswered: !busy && turns.at(-1)?.role === "student",
    voice,
    send: (heard: string, spoken: ReturnType<typeof spokenOf>) => {
      setSent({ heard, after: turns.length });
      return turn(spoken);
    },
    again: () => turn(),
  };
}
