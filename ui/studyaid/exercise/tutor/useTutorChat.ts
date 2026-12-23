// The chat with the tutor of the exercise on screen: what was said, the turn that runs, and asking. Only the student's
// message, or their asking again for one that got no reply, starts a turn: reading the chat never does.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { ImageInput, TranscriptEntry, TutorStatus } from "studyaid-client/api";
import { useTurn } from "../../chat/useTurn";
import { api, keys } from "../../data/client";
import { useExercise } from "../contracts";

/** While a turn that is not run here goes on (another computer's, or one Nexus lost on closing). */
const ELSEWHERE_MS = 2_000;

export function useTutorChat() {
  const { detail, prepareTurn } = useExercise();
  const { id } = detail.exercise;
  const queries = useQueryClient();
  // Asked at every opening: a turn may have ended with the panel closed.
  const transcript = useQuery({ queryKey: keys.transcript(id), queryFn: () => api.transcript(id), refetchOnMount: "always" });
  const refresh = async () => {
    const again = (queryKey: readonly unknown[]) => queries.invalidateQueries({ queryKey, exact: true });
    await Promise.allSettled([again(keys.exercise(id)), again(keys.tutorStatus(id))]);
    // Last: the live reply goes as soon as it is here.
    await again(keys.transcript(id));
  };
  const { turn, error, start } = useTurn(["tutor-turn", "tutor-retry"], {
    mine: (args) => "exerciseId" in args && args.exerciseId === id,
    onEnd: refresh,
  });
  const status = useQuery({
    queryKey: keys.tutorStatus(id),
    queryFn: () => api.tutorStatus(id),
    refetchOnMount: "always",
    refetchInterval: ({ state }) => (state.data?.busy && !turn ? ELSEWHERE_MS : false),
  });
  const elsewhere = !turn && !!status.data?.busy;

  // What that turn adds comes with no news of it.
  const behind =
    !turn && !!status.data && !!transcript.data && transcript.dataUpdatedAt < status.dataUpdatedAt && transcript.data.length < status.data.entries;
  useEffect(() => {
    if (behind) for (const queryKey of [keys.transcript(id), keys.exercise(id)]) void queries.invalidateQueries({ queryKey, exact: true });
  }, [behind, queries, id]);

  const [preparing, setPreparing] = useState(false);
  const [unsaved, setUnsaved] = useState<Error | null>(null);
  /** The work is saved first: the tutor answers over what the student sees. */
  const ask = async (flow: "tutor-turn" | "tutor-retry", message: { text?: string; image?: ImageInput }) => {
    setUnsaved(null);
    setPreparing(true);
    try {
      return await start(flow, { exerciseId: id, ...message, ...(await prepareTurn()) });
    } catch (error) {
      setUnsaved(error as Error);
      return false;
    } finally {
      setPreparing(false);
    }
  };
  /** Refused, the message may be in the chat all the same: with the usage limit reached it waits there for its reply. */
  const waits = (text: string) =>
    !!queries.getQueryData<TutorStatus>(keys.tutorStatus(id))?.unanswered &&
    queries.getQueryData<TranscriptEntry[]>(keys.transcript(id))?.at(-1)?.text === text;

  // «Still answering», once it shows by itself, is not an error any more.
  const [seen, setSeen] = useState<Error | null>(null);
  if (elsewhere && error && seen !== error) setSeen(error);

  return {
    transcript,
    turn,
    elsewhere,
    preparing,
    busy: !!turn || elsewhere || preparing,
    error: unsaved ?? (error === seen ? null : error),
    /** The last message got no reply: it can be asked again as it was. */
    unanswered: !turn && !!status.data?.unanswered,
    /** Whether the server has the message. */
    send: async (text: string, image: ImageInput | null) =>
      (await ask("tutor-turn", { text, ...(image && { image }) })) || waits(text),
    retry: () => ask("tutor-retry", {}),
  };
}
