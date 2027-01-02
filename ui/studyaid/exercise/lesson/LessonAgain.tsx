import backIcon from "@fluentui/svg-icons/icons/arrow_left_16_regular.svg?raw";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { LessonView } from "studyaid-client/learn";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { MathText } from "../../common/MathText";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { ActionError } from "../../common/ActionError";
import { api } from "../../data/client";
import { mathName } from "../../lib/mathName";
import { useExercise } from "../contracts";
import { Quotable } from "../Quotable";
import "../start/start.css";
import { Attempts } from "./Criterion";
import "./lesson.css";
import { Practice } from "./Practice";
import { useSetLearn } from "./useJudged";

/** The lesson read again while solving, in the place of the problem: hidden until the student opens it after an attempt
 * and, once the exercise is closed, whole, with its practice as it was answered. */
export default function LessonAgain({ lesson, onBack }: { lesson: LessonView; onBack: () => void }) {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { detail, closed } = useExercise();
  const { id } = detail.exercise;
  const { explanation, attempted } = detail.learn;
  const hidden = explanation === "hidden";
  const setLearn = useSetLearn(id);
  const reopen = useMutation({ mutationFn: () => api.reopenExplanation(id), onSuccess: setLearn, meta: { inlineError: true } });
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // The button that brought here, or that opened the lesson, is gone.
    if (document.activeElement === document.body) back.current!.focus();
  }, [hidden]);
  return (
    <Quotable label={t("uiLabels.learnPhase", { ns: "catalog" })} className="statement lesson">
      <Button ref={back} className="button button-small button-ghost" onClick={onBack}>
        <Icon svg={backIcon} small />
        {t("learn.backToProblem")}
      </Button>
      {hidden ? (
        <div className="lesson-hidden">
          <h2>{t("learn.hiddenTitle")}</h2>
          <p className="lesson-hint">{t("learn.hiddenWhy")}</p>
          <Button className="button" disabled={!attempted} pending={reopen.isPending} onClick={() => reopen.mutate()}>
            {t("learn.reopen")}
          </Button>
          {!attempted && <p className="lesson-hint">{t("learn.attemptFirst")}</p>}
          {reopen.error && (
            <ActionError>{reopen.error.message}</ActionError>
          )}
        </div>
      ) : (
        lesson.blocks.map((block, index) => (
          <section key={index} aria-label={mathName(block.heading) ?? block.heading} className="lesson-block rise">
            <h2>
              <MathText text={block.heading} />
            </h2>
            <StudyMarkdown math text={block.body} />
            {closed && block.items.map((item) => <Practice key={item.id} item={item} />)}
          </section>
        ))
      )}
      {closed && lesson.criterion.attempts.length > 0 && (
        <section aria-label={t("learn.criterionTitle")} className="criterion">
          <h2>{t("learn.criterionTitle")}</h2>
          <StudyMarkdown text={lesson.criterion.question} className="criterion-question" />
          <Attempts attempts={lesson.criterion.attempts} />
        </section>
      )}
    </Quotable>
  );
}
