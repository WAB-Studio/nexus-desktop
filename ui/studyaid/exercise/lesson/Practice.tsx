import { useEffect, useId, useRef, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { ImageInput } from "studyaid-client/api";
import type { LessonCaseView, LessonItemView } from "studyaid-client/learn";
import { Button, Saving } from "../../../common/Button";
import { TextField } from "../../../common/TextBox";
import { Asks } from "../../common/Asks";
import { Credit } from "../../common/Credit";
import { Player } from "../../common/Player";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { api, media } from "../../data/client";
import { mathName } from "../../lib/mathName";
import { useExercise } from "../contracts";
import { CaptureAnswer } from "./CaptureAnswer";

/** What the cases of a lesson that is being done share. */
export interface Practising {
  /** The item being judged: one at a time in the exercise. */
  judging?: string;
  /** Why the last answer to an item could not be judged. */
  failedOf: (item: string) => string | undefined;
  draftOf: (at: string) => string | undefined;
  write: (at: string, text: string) => void;
  onAnswer: (item: string, text: string) => void;
  onCapture: (item: string, image: ImageInput) => void;
}

/** One thing to practise: a case and, when it was missed, another of the same type. Without `practising` it is only to read. */
export function Practice({ item, practising }: { item: LessonItemView; practising?: Practising }) {
  const { t } = useTranslation("exercise");
  return (
    <div className="practice" data-done={item.done || !practising || undefined}>
      <p className="practice-name">{t("learn.practice")}</p>
      {item.cases.map((one, index) => (
        <div key={index} className={index ? "practice-case rise" : "practice-case"}>
          {index > 0 && <p className="practice-name">{t("learn.anotherCase")}</p>}
          <Case value={one} item={item.id} index={index} practising={index === item.cases.length - 1 ? practising : undefined} />
        </div>
      ))}
    </div>
  );
}

function Case({ value, item, index, practising }: { value: LessonCaseView; item: string; index: number; practising?: Practising }) {
  const { t } = useTranslation("exercise");
  const { exercise, targetLanguage } = useExercise().detail;
  const { id } = exercise;
  const which = index === 0 ? "first" : "follow-up";
  const { input, status, answered } = value;
  const open = status === "open" || status === "retry";
  const settled = useRef<HTMLDivElement>(null);
  const before = useRef(open);
  useEffect(() => {
    // What was answered with had the focus, and is gone.
    if (before.current && !open && document.activeElement === document.body) settled.current!.focus();
    before.current = open;
  }, [open]);

  const busy = !!practising?.judging;
  const judging = practising?.judging === item;
  const failed = judging ? undefined : practising?.failedOf(item);
  return (
    <>
      <StudyMarkdown math text={value.prompt} />
      {value.listen && (
        <Player sound={() => media.lesson(id, item, which)} heard={() => api.lessonHeard(id, item, which)} language={targetLanguage} />
      )}
      <Asks>
        {input === "choice" && (
          <Options
            value={value}
            onChoose={open && practising ? (option) => practising.onAnswer(item, option) : undefined}
            busy={busy}
            judging={judging}
          />
        )}
        {open && practising && input === "image" && (
          <CaptureAnswer replace={status === "retry"} judging={judging} busy={busy} failed={failed} onCapture={(image) => practising.onCapture(item, image)} />
        )}
        {open && practising && (input === "text" || input === "number") && (
          <Written value={value} at={`${item}.${which}`} practising={practising} busy={busy} judging={judging} onAnswer={(text) => practising.onAnswer(item, text)} />
        )}
      </Asks>
      {judging && open && input !== "image" && <Saving>{t("learn.answerJudging")}</Saving>}
      {open && practising && (
        <div role="status" className="practice-said">
          {/* What the judge said of it; the hint, when it said nothing. */}
          {!judging && status === "retry" && (value.missing || value.hint) && (
            <StudyMarkdown math className="practice-miss rise" text={[t("learn.notYet"), value.missing, value.hint].filter(Boolean).join(" ")} />
          )}
          {failed && input !== "image" && <p className="action-error rise">{failed}</p>}
        </div>
      )}
      {!open && (
        <div ref={settled} tabIndex={-1} className="practice-settled rise">
          {value.missing && <p className="lesson-hint">{value.missing}</p>}
          {input !== "choice" && answered && <p className="lesson-hint">{t("learn.yourAnswer", { answer: answered })}</p>}
          <StudyMarkdown
            math
            className={status === "right" ? "practice-right" : "practice-miss"}
            text={status === "right" ? t("learn.right") : t(input === "image" ? "learn.captureShows" : "learn.answerWas", { answer: value.answer })}
          />
          {value.heard && <p className="lesson-hint">{t("learn.itSaid", { text: value.heard })}</p>}
          <Credit credit={value.credit} />
          {value.reason && <StudyMarkdown math text={value.reason} />}
        </div>
      )}
    </>
  );
}

/** A choice: buttons that answer and, once it is settled, the same options with theirs and the right one marked. */
function Options(props: { value: LessonCaseView; onChoose?: (option: string) => void; busy: boolean; judging: boolean }) {
  const { value, onChoose, busy } = props;
  const { t } = useTranslation("exercise");
  const { options = [], answered, answer, status } = value;
  const pressed = useRef<string>(undefined);
  const mark = useId();
  if (onChoose)
    return (
      <div className="practice-options">
        {options.map((option) => {
          const missed = status === "retry" && option === answered;
          return (
            <Button
              key={option}
              className="button practice-option"
              data-tone={missed ? "wrong" : undefined}
              aria-label={mathName(option)}
              aria-describedby={missed ? mark : undefined}
              disabled={busy}
              pending={props.judging && option === pressed.current}
              onClick={() => onChoose((pressed.current = option))}
            >
              <StudyMarkdown math text={option} />
              {missed && <span id={mark} className="practice-mark">{t("learn.yourChoice")}</span>}
            </Button>
          );
        })}
      </div>
    );
  return (
    <ul className="practice-options" aria-label={t("learn.options")}>
      {options.map((option) => {
        const right = option === answer || (status === "right" && option === answered);
        const theirs = option === answered;
        return (
          <li key={option} className="practice-option" data-tone={right ? "right" : theirs ? "wrong" : undefined}>
            <StudyMarkdown math text={option} />
            {theirs && <span className="practice-mark">{t("learn.yourChoice")}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** A word or a number. After a miss the box has what they wrote, to correct it. */
function Written(props: { value: LessonCaseView; at: string; practising: Practising; busy: boolean; judging: boolean; onAnswer: (text: string) => void }) {
  const { value, at, practising, busy } = props;
  const { t } = useTranslation("exercise");
  const text = practising.draftOf(at) ?? value.answered ?? "";
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim() && !busy) props.onAnswer(text.trim());
  };
  return (
    <form className="practice-written" onSubmit={send}>
      <TextField
        fit={value.answerLength ?? 0}
        aria-label={t("learn.answer")}
        inputMode={value.input === "number" ? "decimal" : undefined}
        value={text}
        // Read-only, it keeps the focus.
        readOnly={busy}
        onChange={(event) => practising.write(at, event.target.value)}
      />
      {value.unit && <span className="lesson-hint">{value.unit}</span>}
      <Button type="submit" className="button button-small button-primary" disabled={!text.trim() || busy} pending={props.judging}>
        {t("learn.check")}
      </Button>
    </form>
  );
}
