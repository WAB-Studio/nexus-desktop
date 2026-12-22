// The submission, its one revision and the close: flows of the core, which go on with the window closed. Nothing is sent
// over work that is not saved, and one that is cut says so: it recorded nothing.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import type { FlowArgs } from "studyaid-client/flows";
import { keys } from "../../data/client";
import { useFlow } from "../../data/flow";
import type { ExerciseScreen } from "../contracts";

const FLOWS = ["submission", "revision", "close"] as const;
export type SubmissionFlow = (typeof FLOWS)[number];
type Answers<F extends SubmissionFlow> = Omit<FlowArgs<F>, "exerciseId" | "canvas">;

export type Submission = ReturnType<typeof useSubmission>;

export function useSubmission(exerciseId: string, { flush, prepareTurn }: Pick<ExerciseScreen, "flush" | "prepareTurn">) {
  const queries = useQueryClient();
  const refresh = () =>
    Promise.all([keys.exercises, keys.weekly].map((queryKey) => queries.invalidateQueries({ queryKey })));
  const { info, running, error, start } = useFlow(FLOWS, {
    mine: (args) => args.exerciseId === exerciseId,
    initial: null,
    reduce: () => null,
    onEnd: refresh,
  });
  // The last one the server took while the screen is open, found again after a reload too.
  const [taken, setTaken] = useState<SubmissionFlow | null>(null);
  if (info?.id && taken !== info.flow) setTaken(info.flow);
  const [unsaved, setUnsaved] = useState<Error | null>(null);
  const [seen, setSeen] = useState<Error | null>(null);
  const failed = unsaved ?? error;

  /** Before asking anything of the student: whether their work is saved. */
  const save = async () => {
    setUnsaved(null);
    try {
      await flush();
      return true;
    } catch (error) {
      setUnsaved(error as Error);
      return false;
    }
  };
  /** Whether the server took it. */
  const send = async <F extends SubmissionFlow>(flow: F, answers: Answers<F>) => {
    setTaken(null);
    setUnsaved(null);
    try {
      const { canvas } = await prepareTurn();
      const args = { exerciseId, ...answers, ...(flow !== "close" && canvas && { canvas }) };
      if (!(await start(flow, args as unknown as FlowArgs<F>))) return false;
    } catch (error) {
      setUnsaved(error as Error);
      return false;
    }
    void refresh();
    return true;
  };

  return {
    save,
    send,
    taken,
    running: running ? (info?.flow ?? null) : null,
    /** Why it was not sent, or did not end well; `cut`: it was taken and then lost, with no words from the server. */
    failed: failed && failed !== seen ? { error: failed, cut: !!taken && !unsaved && [undefined, 410].includes(error?.status) } : null,
    /** The student has read why. */
    dismiss: useCallback(() => setSeen(failed), [failed]),
  };
}
