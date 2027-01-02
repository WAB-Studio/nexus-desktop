import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_REFLECTION_CHARS, SELF_ASSESSMENTS, type SelfAssessment } from "studyaid-client/exercise";
import { ActionButton } from "../../../common/Button";
import { Dialog } from "../../../common/Dialog";
import { useKept } from "../../../common/kept";
import { RadioGroup } from "../../../common/RadioGroup";
import { ActionError } from "../../common/ActionError";
import { DictatedBox } from "../../voice/Dictated";
import { emptyWorkWarning } from "../../lib/emptyParts";
import { useExercise } from "../contracts";
import type { Submission } from "./useSubmission";

interface Answers {
  selfAssessment: SelfAssessment;
  reflection: string;
}
const NOTHING: Answers = { selfAssessment: "right", reflection: "" };

/** How hard it was and what the student says of it, with the revision or with the close without it. */
export function CloseDialog(props: {
  revise: boolean;
  /** The confirming button. */
  confirm: string;
  minutes: number;
  submission: Submission;
  onClose: () => void;
  /** The server has it. */
  onClosed: () => void;
}) {
  const { revise, submission } = props;
  const { t } = useTranslation(["exercise", "catalog"]);
  const { detail, flush, frozen } = useExercise();
  const { id } = detail.exercise;
  const [kept, keep] = useKept<Answers>(`studyaid.close.${id}`);
  const { selfAssessment, reflection } = kept ?? NOTHING;
  const box = useId();
  // Empty parts give no evidence: the student is told, and may close anyway.
  const [empty, setEmpty] = useState<string | null>(null);
  const { work } = detail.screen;
  useEffect(() => {
    let current = true;
    void flush()
      .catch(() => {})
      .then(() => emptyWorkWarning(id, work))
      .then((warning) => current && setEmpty(warning));
    return () => {
      current = false;
    };
  }, [flush, id, work]);

  const send = async () => {
    const answers = { selfAssessment, reflection: reflection.trim() || undefined };
    if (await submission.send(revise ? "revision" : "close", answers)) props.onClosed();
  };
  return (
    <Dialog
      title={t(revise ? "submission.reviseTitle" : "submission.closeTitle")}
      description={t(revise ? "submission.reviseDescription" : "submission.closeDescription")}
      onClose={props.onClose}
      actions={
        <ActionButton className="button button-primary" disabled={frozen} action={send}>
          {props.confirm}
        </ActionButton>
      }
    >
      <div className="submission-form">
        {empty && (
          <p className="submission-warning rise" role="status">
            {t("finish.emptyWarning", { warning: empty })}
          </p>
        )}
        <p className="submission-time">{t("finish.activeTime", { active: props.minutes })}</p>
        <div className="submission-field">
          <h3>{t("finish.howHard")}</h3>
          <RadioGroup
            label={t("finish.howHard")}
            value={selfAssessment}
            choices={SELF_ASSESSMENTS.map((value) => ({ value, label: t(`selfAssessments.${value}`, { ns: "catalog" }) }))}
            onChange={(value) => keep({ reflection, selfAssessment: value })}
          />
        </div>
        <div className="submission-field">
          <label htmlFor={box}>{t("finish.reflection")}</label>
          <DictatedBox
            id={box}
            place={`close/${id}`}
            grow
            value={reflection}
            maxLength={MAX_REFLECTION_CHARS}
            placeholder={t("finish.reflectionPlaceholder")}
            onChange={(reflection) => keep({ selfAssessment, reflection })}
          />
        </div>
        {submission.failed && <ActionError>{submission.failed}</ActionError>}
      </div>
    </Dialog>
  );
}
