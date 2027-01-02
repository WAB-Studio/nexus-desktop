// A part: what it asks and what it plays, its answer, and what the grading says of it. Each way to answer has its file,
// which draws its answer inside a `PartCard`.
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { DiagnosticResult } from "studyaid-client/api";
import { PartAnswerContext, type PartAnswer } from "../../common/FillableTable";
import { Disclosure } from "../../../common/Disclosure";
import { Player } from "../../common/Player";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { api, media } from "../../data/client";
import type { Typing } from "../../keyboard/typing";
import { voidedBy } from "../../lib/submission";
import { useExercise } from "../contracts";
import { PartBadge } from "../submission/PartState";
import { ReportPart, Unheard } from "../submission/Report";
import { HeardText } from "./HeardText";
import { plays, type Part } from "./workFile";

export interface PartProps {
  part: Part;
  /** Whether it took it: it does not once it is closed, being graded, already met, or void. */
  onChange: (change: (part: Part) => Part) => boolean;
  /** One of those: it is over. */
  over: boolean;
  /** Over, or there is no computer now: what was being said then is still its answer. */
  readOnly: boolean;
  /** How its box is typed, in a language that needs it. */
  typing: Typing | null;
  /** A closed diagnostic's answer to it. */
  result?: DiagnosticResult;
}

export function PartCard({ part, note, answer = null, children }: {
  part: Part;
  /** Beside how it stands. */
  note?: ReactNode;
  /** The tables of what it asks are its answer. */
  answer?: PartAnswer | null;
  children: ReactNode;
}) {
  const { t } = useTranslation("exercise");
  const { detail, closed } = useExercise();
  const { id } = detail.exercise;
  const name = t("part", { part: part.id });
  const voided = voidedBy(detail.reports, part.id);
  // A capture is not in the part.
  const answered = part.input === "image" || !!part.takes || !!part.final.trim() || part.steps.some((step) => step.trim());
  // Said, and not understood: its take says so, and «not answered» would be wrong.
  const lost = !!part.takes && !part.final;
  const head = (
    <header className="part-head">
      <h2>
        {name} {!lost && <PartBadge part={part.id} />} {note}
      </h2>
      <ReportPart part={part.id} />
    </header>
  );
  const body = (
    <>
      <PartAnswerContext value={answer}>
        <StudyMarkdown math text={part.ask} className="part-ask" />
      </PartAnswerContext>
      {plays(part) && (
        <Player
          sound={() => media.part(id, part.id)}
          heard={() => api.heardPart(id, part.id)}
          language={detail.targetLanguage}
          unable={<Unheard part={part.id} what="listen" />}
        />
      )}
      {(!voided || answered) && children}
      {closed && plays(part) && <HeardText part={part.id} />}
    </>
  );
  return (
    <section aria-label={name} className="panel part">
      {voided ? (
        // It counts for nothing: out of the way, and there to read.
        <Disclosure summary={head}>
          <div className="part-void">
            <p>{t(`report.verdicts.${voided.verdict}`)}</p>
            {body}
          </div>
        </Disclosure>
      ) : (
        <>
          {head}
          {body}
        </>
      )}
    </section>
  );
}
