import offIcon from "@fluentui/svg-icons/icons/image_off_20_regular.svg?raw";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Icon } from "../../../common/Icon";
import { ActionError } from "../../common/ActionError";
import { CapturePicker, captureOf } from "../../common/CapturePicker";
import { api, keys, media } from "../../data/client";
import { unreadableRevision } from "../../lib/submission";
import { useExercise } from "../contracts";
import { PartCard, type PartProps } from "./PartCard";

/** Work done in another program: its answer is the last capture sent. */
export function ImagePart({ part, readOnly }: PartProps) {
  const { t } = useTranslation(["exercise", "catalog", "common"]);
  const { exercise, submission, events } = useExercise().detail;
  const queries = useQueryClient();
  const send = useMutation({
    mutationFn: async (file: File) => api.addPartImage(exercise.id, part.id, { image: await captureOf(file) }),
    onSettled: () => queries.invalidateQueries({ queryKey: keys.exercise(exercise.id), exact: true }),
    meta: { inlineError: true },
  });
  const graded = submission?.parts.find((one) => one.part === part.id);
  const unreadable = submission?.state !== "grading" && unreadableRevision(submission, part.id);
  // The one the grade that stands was given to, else the last one sent.
  const shown = graded?.capture ?? events.flatMap((event) => (event.type === "image_added" && event.data.part === part.id ? [event.id] : [])).at(-1);
  // Asked anew each time it shows: the platform keeps it only for a while.
  const { data: capture } = useQuery({ queryKey: keys.partImage(exercise.id, part.id, shown ?? 0), queryFn: () => media.partImage(exercise.id, part.id, shown!), enabled: shown !== undefined, staleTime: Infinity, gcTime: 0 });
  return (
    <PartCard
      part={part}
      note={
        unreadable && (
          <span className="part-mark part-unsure">
            <Icon svg={offIcon} small />
            {t("submission.revisionUnreadable")}
          </span>
        )
      }
    >
      {shown === undefined ? (
        <p className="part-hint">{t("work.image.none")}</p>
      ) : (
        <img className="part-capture rise" src={capture} alt={t("work.image.alt", { part: part.id })} />
      )}
      {!readOnly && (
        <CapturePicker busy={send.isPending} replace={shown !== undefined} onFile={send.mutate}>
          {send.isPending && t("work.image.sending")}
        </CapturePicker>
      )}
      {send.error && <ActionError onRetry={() => send.mutate(send.variables!)}>{send.error.message}</ActionError>}
      {!readOnly && submission?.state !== "grading" && graded?.status === "unreadable" && (
        <p className="part-unsure">{t("work.image.retake", { action: t("uiLabels.submitRevision", { ns: "catalog" }) })}</p>
      )}
      {unreadable && <p className="part-unsure">{t(`work.image.revisionUnreadable.${unreadable}`)}</p>}
    </PartCard>
  );
}
