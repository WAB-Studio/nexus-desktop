import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { ExerciseDetail } from "studyaid-client/api";
import type { FlowArgs } from "studyaid-client/flows";
import type { LearnState } from "studyaid-client/learn";
import { flowValue, watchedValue, type FlowInfo } from "../../../api/studyaid";
import { keys } from "../../data/client";
import { useRunningFlows } from "../../data/live";
import { playSound } from "../../lib/sounds";

type Judged = "lesson-answer" | "lesson-capture" | "lesson-criterion";
type Sent<F extends Judged> = Omit<FlowArgs<F>, "exerciseId">;

/** The new state of the lesson, on screen at once. */
export function useSetLearn(exerciseId: string) {
  const queries = useQueryClient();
  return (learn: LearnState) =>
    queries.setQueryData<ExerciseDetail>(keys.exercise(exerciseId), (detail) => detail && { ...detail, learn });
}

/** Sends the student's answer to be judged, at once or by an agent. One that fails or is cut spends no try: nothing of it
 * is recorded, and what they wrote is still theirs to send. `right`: how it went, for its sound. */
export function useJudged<F extends Judged>(flow: F, exerciseId: string, right: (learn: LearnState, sent: Sent<F>) => boolean) {
  const setLearn = useSetLearn(exerciseId);
  const judge = useMutation({
    mutationFn: ({ sent, id }: { sent: Sent<F>; id?: string }): Promise<LearnState> =>
      id ? watchedValue<F>(id) : flowValue(flow, { ...sent, exerciseId } as FlowArgs<F>),
    onSuccess: (learn, { sent }) => {
      setLearn(learn);
      playSound(right(learn, sent) ? "right" : "wrong");
    },
    meta: { inlineError: true },
  });
  const running = useRunningFlows().find(
    (info): info is FlowInfo<F> => info.flow === flow && (info.args as FlowArgs<Judged>).exerciseId === exerciseId,
  );
  const { isIdle, mutate } = judge;
  // Left while it was being judged, with the window closed: its answer is still to come.
  useEffect(() => {
    if (running && isIdle) mutate({ sent: running.args as Sent<F>, id: running.id });
  }, [running, isIdle, mutate]);
  return {
    send: (sent: Sent<F>) => mutate({ sent }),
    /** What is being judged now. */
    judging: judge.isPending ? judge.variables.sent : undefined,
    /** What could not be judged, and why. */
    failed: judge.error ? { sent: judge.variables!.sent, message: judge.error.message } : undefined,
  };
}
