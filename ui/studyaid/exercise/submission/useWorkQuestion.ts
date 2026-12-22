import { useState } from "react";
import { flushSync } from "react-dom";
import { useConfirm } from "../../../common/useConfirm";
import { emptyWorkWarning } from "../../lib/emptyParts";
import { useExercise } from "../contracts";
import type { Submission } from "./useSubmission";

type Question = Parameters<ReturnType<typeof useConfirm>["ask"]>[0];

/** A question about the work as it is on the server: it is saved first, and `question` is told what of it is empty. */
export function useWorkQuestion(submission: Submission) {
  const { exercise, screen } = useExercise().detail;
  const { ask, dialog } = useConfirm();
  const [checking, setChecking] = useState(false);
  const check = async (question: (empty: string | null) => Question) => {
    setChecking(true);
    const saved = await submission.save();
    const empty = saved ? await emptyWorkWarning(exercise.id, screen.work) : null;
    // Its button has the focus back before the question takes it, and gives it back there.
    flushSync(() => setChecking(false));
    if (saved) ask(question(empty));
  };
  return { checking, check, ask, dialog };
}
