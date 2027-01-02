import nextIcon from "@fluentui/svg-icons/icons/arrow_right_16_regular.svg?raw";
import rightIcon from "@fluentui/svg-icons/icons/checkmark_16_regular.svg?raw";
import wrongIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, type Ref } from "react";
import { useTranslation } from "react-i18next";
import type { LessonView } from "studyaid-client/learn";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { Asks } from "../../common/Asks";
import { ActionError } from "../../common/ActionError";
import { DictatedBox } from "../../voice/Dictated";
import { api, keys } from "../../data/client";
import { useLatest } from "../../lib/useLatest";
import { useExercise } from "../contracts";
import type { useJudged } from "./useJudged";

const LEAST_CHARS = 3;
const MOST_CHARS = 500;

/** Once every case is settled, the student says how they tell: a judge accepts it or says what it misses, and then the
 * problem can start. */
export function Criterion(props: {
  lesson: LessonView;
  judge: ReturnType<typeof useJudged<"lesson-criterion">>;
  draft: string;
  onDraft: (text: string) => void;
  /** The problem starts. */
  onDone: () => void;
}) {
  const { lesson, judge, draft, onDraft } = props;
  const { t } = useTranslation("exercise");
  const { id } = useExercise().detail.exercise;
  const queries = useQueryClient();
  const { accepted, attempts, canStart, question } = lesson.criterion;
  const judging = !!judge.judging;
  const start = useMutation({
    mutationFn: () => api.finishLesson(id),
    onSuccess: async () => {
      props.onDone();
      await queries.invalidateQueries({ queryKey: keys.exercise(id), exact: true });
    },
    meta: { inlineError: true },
  });

  const last = useRef<HTMLDivElement>(null);
  const latest = useLatest({ draft, onDraft });
  const sent = attempts.at(-1)?.text;
  useEffect(() => {
    const { draft, onDraft } = latest.current;
    if (!sent || draft.trim() !== sent) return;
    // It is over the box now, with its reply: the box is for the next one.
    onDraft("");
    last.current!.focus();
  }, [attempts.length, sent, latest]);

  return (
    <section aria-label={t("learn.criterionTitle")} className="criterion">
      <h2>{t("learn.criterionTitle")}</h2>
      <StudyMarkdown text={question} className="criterion-question" />
      <Attempts attempts={attempts} last={last} />
      <Asks>
        {!accepted && (
          <>
            <p className="lesson-hint">{t("learn.criterionJudged")}</p>
            <DictatedBox
              place={`criterion/${id}`}
              grow
              rows={2}
              maxLength={MOST_CHARS}
              aria-label={t("learn.criterionTitle")}
              placeholder={t("learn.criterionPlaceholder")}
              value={draft}
              disabled={!lesson.practised}
              readOnly={judging}
              onChange={onDraft}
            />
            {!lesson.practised && <p className="lesson-hint">{t("learn.practiseFirst")}</p>}
            {judge.failed && (
              <ActionError>{judge.failed.message}</ActionError>
            )}
            <Button
              className="button button-primary"
              disabled={!lesson.practised || draft.trim().length < LEAST_CHARS}
              pending={judging}
              onClick={() => judge.send({ text: draft.trim() })}
            >
              {t("learn.sendCriterion")}
            </Button>
            {/* Never held back: writing it again comes first, going on is the second way. */}
            {canStart && <p className="lesson-hint rise">{t("learn.criterionOpen")}</p>}
          </>
        )}
        {start.error && (
          <ActionError>{start.error.message}</ActionError>
        )}
        {(accepted || canStart) && (
          <Button className={accepted ? "button button-primary" : "button"} disabled={judging} pending={start.isPending} onClick={() => start.mutate()}>
            {t("learn.start")}
            <Icon svg={nextIcon} small />
          </Button>
        )}
      </Asks>
    </section>
  );
}

/** Each criterion sent, with whether it holds and the reply. */
export function Attempts({ attempts, last }: { attempts: LessonView["criterion"]["attempts"]; last?: Ref<HTMLDivElement> }) {
  const { t } = useTranslation("exercise");
  return attempts.map(({ text, accepted, reply }, index) => (
    <div key={index} ref={index === attempts.length - 1 ? last : undefined} tabIndex={-1} className="attempt rise">
      <p className="attempt-text">{text}</p>
      <div className="attempt-verdict" data-tone={accepted ? "right" : "wrong"}>
        <p className={accepted ? "practice-right" : "practice-miss"}>
          <Icon svg={accepted ? rightIcon : wrongIcon} small />
          {t(accepted ? "learn.right" : "learn.notYet")}
        </p>
        {reply && <StudyMarkdown text={reply} />}
      </div>
    </div>
  ));
}
