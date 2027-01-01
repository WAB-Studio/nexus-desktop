// The first view of an exercise, the same in every kind: its statement. The blanks of its tables are the student's work.
import backIcon from "@fluentui/svg-icons/icons/arrow_left_16_regular.svg?raw";
import nextIcon from "@fluentui/svg-icons/icons/arrow_right_16_regular.svg?raw";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { STATEMENT_TABLES_FILE, TABS } from "studyaid-client/views";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { PartAnswerContext, usePartAnswer } from "../../common/FillableTable";
import { ExerciseCourseIntro } from "../../curriculum/CourseIntro";
import { useExercise } from "../contracts";
import { useFile } from "../files";
import { Quotable } from "../Quotable";
import { PLACES } from "../registry";
import { Readme } from "./Readme";
import "./start.css";

const README = TABS["start-here"].file!;

export default function StartHere() {
  const { detail } = useExercise();
  const [rereading, setRereading] = useState(false);
  const lesson = detail.learn.phase === "solve" ? detail.learn.lesson : null;
  if (lesson && rereading) return <PLACES.LessonAgain lesson={lesson} onBack={() => setRereading(false)} />;
  return detail.exercise.diagnostic ? <Diagnostic /> : <Statement onLesson={lesson ? () => setRereading(true) : undefined} />;
}

function Statement({ onLesson }: { onLesson?: () => void }) {
  const { t } = useTranslation(["exercise", "catalog", "translation"]);
  const { center } = useExercise();
  const readme = useFile(README);
  const tables = useFile(STATEMENT_TABLES_FILE);
  const error = readme.error ?? tables.error;
  return (
    <div className="statement">
      {onLesson && (
        <Button className="button button-small button-ghost" onClick={onLesson}>
          <Icon svg={backIcon} small />
          {t("startHere.backToLesson")}
        </Button>
      )}
      {error ? (
        <LoadError message={error.message} onRetry={() => Promise.all([readme.refetch(), tables.refetch()])} />
      ) : readme.text === undefined || tables.text === undefined ? (
        <Skeleton shape="lines" />
      ) : (
        <>
          <Quotable label={t("uiLabels.startHere", { ns: "catalog" })} className="statement-text rise-list">
            <FilledTables key={tables.version} filled={tables.text} onFilled={tables.edit}>
              <Readme text={readme.text} />
            </FilledTables>
          </Quotable>
          <Button className="button button-primary statement-next" onClick={center.work}>
            {t("studyaid.view.toExercise", { ns: "translation" })}
            <Icon svg={nextIcon} small />
          </Button>
        </>
      )}
    </div>
  );
}

function FilledTables({ filled, onFilled, children }: { filled: string; onFilled: (filled: string) => void; children: ReactNode }) {
  const { answer } = usePartAnswer(filled, useExercise().closed, onFilled);
  return <PartAnswerContext value={answer}>{children}</PartAnswerContext>;
}

/** The course it places the student in, then what it is, and the way to its questions. */
function Diagnostic() {
  const { t } = useTranslation("exercise");
  const { detail, center } = useExercise();
  const { text, error, refetch } = useFile(README);
  return (
    <div className="statement">
      <ExerciseCourseIntro exercise={detail.exercise} />
      {error ? <LoadError message={error.message} onRetry={refetch} /> : text === undefined ? <Skeleton shape="lines" /> : <Readme text={text} />}
      <Button className="button button-primary" onClick={center.work}>
        {t("startHere.goToQuestions")}
        <Icon svg={nextIcon} small />
      </Button>
    </div>
  );
}
