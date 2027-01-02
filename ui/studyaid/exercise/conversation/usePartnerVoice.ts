import { useState } from "react";
import type { ConversationTurn } from "studyaid-client/api";
import { url } from "../../data/server";
import { say } from "../../voice/sound";
import { useExercise } from "../contracts";

type Line = Pick<ConversationTurn, "ts" | "text">;

/** The other person's lines, aloud, in the voice they have all along: one of the exercise's. */
export function usePartnerVoice(language: string) {
  const { id } = useExercise().detail.exercise;
  /** The last one asked for. */
  const [line, setLine] = useState<{ ts: string; state: "coming" | "said" | "unplayable" }>();
  const play = async ({ ts, text }: Line, rate = 1) => {
    const asked = { ts, state: "coming" } as const;
    setLine(asked);
    const said = await say(url`/api/exercises/${id}/speak/voice`, text, language, { rate });
    setLine((now) => (now === asked ? { ts, state: said ? "said" : "unplayable" } : now));
  };
  return { play, stateOf: ({ ts }: Line) => (line?.ts === ts ? line.state : undefined) };
}
export type PartnerVoice = ReturnType<typeof usePartnerVoice>;
