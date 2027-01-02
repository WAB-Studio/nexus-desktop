// The lesson before a problem on a topic that is new: its explanation, a practice under each block, and the criterion the
// student states. Nothing of the problem shows until it starts.
import { useTranslation } from "react-i18next";
import type { LessonView } from "studyaid-client/learn";
import { useKept } from "../../../common/kept";
import { MathText } from "../../common/MathText";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { mathName } from "../../lib/mathName";
import { useExercise } from "../contracts";
import { Quotable } from "../Quotable";
import "../start/start.css";
import { Criterion } from "./Criterion";
import "./lesson.css";
import { Practice, type Practising } from "./Practice";
import { useJudged } from "./useJudged";

export default function Lesson({ lesson }: { lesson: LessonView }) {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { exercise } = useExercise().detail;
  /** What is written and not sent, by the case it answers. */
  const [kept, keep] = useKept<Record<string, string>>(`studyaid.lesson.${exercise.id}`);
  const draftOf = (at: string) => kept?.[at];
  const write = (at: string, text: string) => keep({ ...kept, [at]: text });

  // A second case may have just opened after the one judged.
  const answer = useJudged("lesson-answer", exercise.id, (learn, { item }) => lastJudged(learn.lesson, item) === "right");
  const capture = useJudged("lesson-capture", exercise.id, (learn, { item }) => lastJudged(learn.lesson, item) === "right");
  const criterion = useJudged("lesson-criterion", exercise.id, (learn) => !!learn.lesson?.criterion.accepted);
  const practising: Practising = {
    judging: answer.judging?.item ?? capture.judging?.item,
    failedOf: (item) => [answer, capture].find(({ failed }) => failed?.sent.item === item)?.failed?.message,
    draftOf,
    write,
    onAnswer: (item, text) => answer.send({ item, answer: text }),
    onCapture: (item, image) => capture.send({ item, image }),
  };
  return (
    <Quotable label={t("uiLabels.learnPhase", { ns: "catalog" })} className="statement lesson">
      <header>
        <h1 className="lesson-name">{t("uiLabels.learnPhase", { ns: "catalog" })}</h1>
        <p className="lesson-hint">{t("learn.why")}</p>
      </header>
      {exercise.hook && (
        <section aria-label={t("learn.hook")} className="problem-box">
          <h2 className="problem-title">{t("learn.hook")}</h2>
          <StudyMarkdown text={exercise.hook} />
        </section>
      )}
      {lesson.blocks.map((block, index) => (
        <section key={index} aria-label={mathName(block.heading) ?? block.heading} className="lesson-block">
          <h2>
            <MathText text={block.heading} />
          </h2>
          <StudyMarkdown math text={block.body} />
          {block.items.map((item) => (
            <Practice key={item.id} item={item} practising={practising} />
          ))}
        </section>
      ))}
      <Criterion lesson={lesson} judge={criterion} draft={draftOf("criterion") ?? ""} onDraft={(text) => write("criterion", text)} onDone={() => keep({})} />
    </Quotable>
  );
}

/** How the last case answered of an item went. */
const lastJudged = (lesson: LessonView | null, id: string) =>
  lesson?.blocks
    .flatMap(({ items }) => items)
    .find((item) => item.id === id)
    ?.cases.findLast(({ status }) => status !== "open")?.status;
