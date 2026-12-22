import offIcon from "@fluentui/svg-icons/icons/image_off_20_regular.svg?raw";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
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
        <img className="part-capture rise" src={media.partImage(exercise.id, part.id, shown)} alt={t("work.image.alt", { part: part.id })} />
      )}
      {!readOnly && (
        <CapturePicker busy={send.isPending} replace={shown !== undefined} onFile={send.mutate}>
          {send.isPending && t("work.image.sending")}
        </CapturePicker>
      )}
      {send.error && (
        <div role="alert" className="part-failed rise">
          <p>{send.error.message}</p>
          <Button className="button button-small" onClick={() => send.mutate(send.variables!)}>
            {t("tryAgain", { ns: "common" })}
          </Button>
        </div>
      )}
      {!readOnly && submission?.state !== "grading" && graded?.status === "unreadable" && (
        <p className="part-unsure">{t("work.image.retake", { action: t("uiLabels.submitRevision", { ns: "catalog" }) })}</p>
      )}
      {unreadable && <p className="part-unsure">{t(`work.image.revisionUnreadable.${unreadable}`)}</p>}
    </PartCard>
  );
}
