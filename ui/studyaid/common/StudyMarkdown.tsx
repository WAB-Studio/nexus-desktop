import { createContext, use, useCallback, useMemo, type ComponentProps } from "react";
import type { Components, ExtraProps } from "react-markdown";
import { useNavigate } from "react-router";
import { SAY_FENCE, SOUND_FENCE } from "studyaid-client/sounds";
import { textOf } from "../../markdown/hast";
import { RichMarkdown, type Fences } from "../../markdown/RichMarkdown";
import { Wide } from "../../markdown/Wide";
import { tableModel } from "../lib/fillableTable";
import { stripMarks } from "../lib/tutorMarks";
import { AnswerTable, PartAnswerContext } from "./FillableTable";
import { MouthBlock, SayBlock } from "./SoundFigure";
import { Suggestion } from "./Suggestion";
import { cellText, tableCells } from "./tableCells";

/** Whether `$…$` is maths. On for the exercises that write it (problems); off elsewhere, where `$` is a shell prompt or
 * a price. */
export const MathContext = createContext(false);

/** What a link to the manual does inside an exercise, which stays on screen (`/manual/<track>/<level>#<topic>`); `null`,
 * the manual's page opens. */
export const OpenManual = createContext<((href: string) => void) | null>(null);

/**
 * A table with blanks takes answers only in a part's statement, as its answer, or in Start here's, as the student's
 * work (a PartAnswerContext); when the answer is text of the part's box, and everywhere else, it is a plain table.
 */
function Table({ node, ...rest }: ComponentProps<"table"> & ExtraProps) {
  const answer = use(PartAnswerContext);
  const models = useMemo(() => {
    if (!answer?.tables || !node) return null;
    const cells = tableCells(node, cellText);
    // An answer saved before cells kept their maths holds the text of all KaTeX draws: still read back from it.
    const before = tableCells(node, textOf);
    return { model: tableModel(cells.header, cells.body), before: tableModel(before.header, before.body) };
  }, [answer?.tables, node]);
  return (
    <Wide as="div" className="markdown-scroll">
      {answer && models && models.model.blanks > 0 ? <AnswerTable {...models} answer={answer} /> : <table {...rest} />}
    </Wide>
  );
}

const COMPONENTS: Components = { table: Table };
const FENCES: Fences = { suggestion: Suggestion, [SOUND_FENCE]: MouthBlock, [SAY_FENCE]: SayBlock };

/** What the agents and the student write, everywhere in studyAid. `math` turns the formulas on or off here, whatever
 * the exercise says. The tutor's marks (`[[say]]`, and those of older transcripts) are never shown. */
export function StudyMarkdown({ text, className, math }: { text: string; className?: string; math?: boolean }) {
  const inherited = use(MathContext);
  const openManual = use(OpenManual);
  const navigate = useNavigate();
  const onLink = useCallback(
    (href: string) => (openManual && href.startsWith("/manual/") ? openManual(href) : void navigate(href)),
    [openManual, navigate],
  );
  return (
    <RichMarkdown
      text={stripMarks(text)}
      className={className}
      math={math ?? inherited}
      fences={FENCES}
      components={COMPONENTS}
      onLink={onLink}
    />
  );
}
