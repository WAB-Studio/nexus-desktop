// The submission, its one revision and the close: flows, which go on with the window closed. Nothing is sent
// over work that is not saved, and one that was not sent says so until the server is back; one that is cut, until it is sent again.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FlowArgs } from "studyaid-client/flows";
import type { ApiError } from "../../../api/studyaid";
import { noteClosedHere } from "../../capybara/useEarned";
import { keys } from "../../data/client";
import { useFlow } from "../../data/flows";
import { useLink } from "../../data/live";
import { forgetLists } from "../../data/query";
import type { ExerciseScreen } from "../contracts";

const FLOWS = ["submission", "revision", "close"] as const;
export type SubmissionFlow = (typeof FLOWS)[number];
type Answers<F extends SubmissionFlow> = Omit<FlowArgs<F>, "exerciseId" | "canvas">;

export type Submission = ReturnType<typeof useSubmission>;

export function useSubmission(exerciseId: string, { flush, prepareTurn }: Pick<ExerciseScreen, "flush" | "prepareTurn">) {
  const { t } = useTranslation(["exercise", "translation"]);
  const queries = useQueryClient();
  const refresh = () =>
    Promise.all([forgetLists(queries), ...[keys.exercises, keys.weekly].map((queryKey) => queries.invalidateQueries({ queryKey }))]);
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
  // The server said nothing against it: it did not get there, or was lost on its way (`cut`).
  const lost = [undefined, 410].includes((failed as ApiError | null)?.status);
  const cut = lost && !!taken && !unsaved;
  const up = useLink().state === "up";
  useEffect(() => {
    // One that was cut had begun: they read that it has to be sent again, wherever they were.
    if (up && lost && !cut) setSeen(failed);
  }, [up]);

  /** Before asking anything of the student: whether their work is saved. */
  const save = async () => {
    setUnsaved(null);
    setSeen(error);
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
    if (flow === "close") noteClosedHere(exerciseId);
    void refresh();
    return true;
  };

  const why = (failed: Error) => {
    if (!lost) return failed.message;
    return cut ? t(`submission.cut.${taken}`) : `${t("studyaid.view.notSent", { ns: "translation" })} ${failed.message}`;
  };

  return {
    save,
    send,
    taken,
    running: running ? (info?.flow ?? null) : null,
    /** Why it was not sent, or did not end well, as the student reads it. */
    failed: failed && failed !== seen ? why(failed) : null,
    /** The student has read why. */
    dismiss: useCallback(() => setSeen(failed), [failed]),
  };
}
