// Before and after: struck through in red what goes away, in green what comes in. For the course designer's proposals
// (the profile, the syllabus) before they are applied.
import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { diffLines, diffWords, hunks, type Piece } from "../lib/diff";
import "./common.css";

const TAGS = { same: Fragment, del: "del", add: "ins" } as const;

const Words = ({ pieces }: { pieces: Piece[] }) =>
  pieces.map(({ type, text }, i) => {
    const Tag = TAGS[type];
    return <Tag key={i}>{text}</Tag>;
  });

/** A text (the profile) as the lines that change, with a little context; the rest folded. */
export function TextDiff({ before, after }: { before: string; after: string }) {
  const { t } = useTranslation("settings");
  const pieces = diffLines(before, after);
  if (pieces.every((piece) => piece.type === "same")) return <p className="diff-note">{t("diff.none")}</p>;

  const { hunks: changed, skippedAfter } = hunks(pieces);
  const rows: ReactNode[] = [];
  const skipped = (count: number, key: string) =>
    count > 0 &&
    rows.push(
      <div key={key} className="diff-note">
        ⋯ {t("diff.unchanged", { count })}
      </div>,
    );
  changed.forEach((hunk, h) => {
    skipped(hunk.skippedBefore, `skipped-${h}`);
    for (let i = 0; i < hunk.pieces.length; i++) {
      const piece = hunk.pieces[i];
      const next = hunk.pieces[i + 1];
      const alone = hunk.pieces[i + 2]?.type !== "add" && hunk.pieces[i - 1]?.type !== "del";
      // A line replaced by one line: one row, word by word.
      if (piece.type === "del" && next?.type === "add" && alone) {
        rows.push(
          <div key={`${h}-${i}`} className="diff-line diff-changed">
            <Words pieces={diffWords(piece.text, next.text)} />
          </div>,
        );
        i++;
        continue;
      }
      const Line = piece.type === "same" ? "div" : TAGS[piece.type];
      rows.push(
        <Line key={`${h}-${i}`} className="diff-line">
          {piece.text || " "}
        </Line>,
      );
    }
  });
  skipped(skippedAfter, "end");
  return <div className="diff rise">{rows}</div>;
}

/** Longer than this, word by word, so the change inside stands out. */
const LONG = 40;

/** One value that changes (a goal, a weekly target, a topic's description): before → after. */
export const ValueDiff = ({ before, after }: { before: string; after: string }) => (
  <span className="diff-value">
    {before.length > LONG || after.length > LONG ? (
      <Words pieces={diffWords(before, after)} />
    ) : (
      <>
        <del>{before}</del> → <ins>{after}</ins>
      </>
    )}
  </span>
);
