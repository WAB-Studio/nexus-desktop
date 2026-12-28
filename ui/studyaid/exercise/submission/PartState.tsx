// How a part stands after the submission, never a grade. While it is graded again, the last round's says nothing.
import chatIcon from "@fluentui/svg-icons/icons/chat_20_regular.svg?raw";
import { useTranslation } from "react-i18next";
import type { PartStatus } from "studyaid-client/exercise";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { useExercise, useTutor } from "../contracts";
import "./submission.css";

const LOOK: Record<PartStatus, string> = {
  met: "chip-ok",
  partly: "chip-wait",
  not_met: "chip-fail",
  unanswered: "chip-neutral",
  unreadable: "chip-wait",
  void: "chip-neutral",
};

/** Beside the part's name, from the feedback on. */
export function PartBadge({ part }: { part: string }) {
  const { t } = useTranslation("catalog");
  const { submission } = useExercise().detail;
  const status = submission?.state === "grading" ? undefined : submission?.parts.find((one) => one.part === part)?.status;
  // Its report's own label says so.
  if (status === "void") return null;
  return status && <span className={`chip ${LOOK[status]}`}>{t(`partStatuses.${status}`)}</span>;
}

/** Under the part's answer: what the feedback says of it or, when it says nothing, the way to the feedback. */
export function PartFeedback({ part }: { part: string }) {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { submission } = useExercise().detail;
  const { show } = useTutor();
  const mine = submission?.state === "feedback" ? submission.parts.find((one) => one.part === part) : undefined;
  // One sent empty needs no more than its badge: there is nothing of it to comment on.
  if (!mine || (!mine.feedback && mine.status === "unanswered")) return null;
  return (
    <div role="note" aria-label={t("submission.partFeedback")} className="part-feedback rise">
      {mine.feedback ? (
        <>
          <p className="part-feedback-title">{t("submission.partFeedback")}</p>
          <StudyMarkdown math text={mine.feedback} />
        </>
      ) : (
        <Button className="button button-small button-ghost" onClick={show}>
          <Icon svg={chatIcon} />
          {t("submission.feedbackInTab", { tab: t("uiLabels.tutor", { ns: "catalog" }) })}
        </Button>
      )}
    </div>
  );
}
