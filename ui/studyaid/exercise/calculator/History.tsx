import editIcon from "@fluentui/svg-icons/icons/edit_16_regular.svg?raw";
import type { ClipboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { Calculation } from "studyaid-client/calculator";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { ASSIGNMENT, prettyExpression, roundResult, splitAssignment } from "../../lib/calculatorFormat";
import type { CalculatorState } from "./useCalculator";

/** What was calculated, the newest first, right under the input: a line gives its result, or itself, back. */
export function History({ calculator }: { calculator: CalculatorState }) {
  const { newestFirst, history } = calculator;
  const { t } = useTranslation("exercise");
  if (!history.data) return null;
  if (!newestFirst.length) return <p className="calc-empty">{t("calculator.emptyHistory")}</p>;
  return (
    <ol aria-label={t("calculator.history")} className="calc-history" onCopy={copyLines}>
      {newestFirst.map((line, index) => (
        <Line key={newestFirst.length - index} line={line} calculator={calculator} />
      ))}
    </ol>
  );
}

function Line({ line, calculator }: { line: Calculation; calculator: CalculatorState }) {
  const { decimal, write, replace } = calculator;
  const { t } = useTranslation("exercise");
  const { name, value } = splitAssignment(line.result);
  const { text, rounded } = roundResult(value, decimal);
  const expression = name ? line.expression.replace(ASSIGNMENT, "") : line.expression;
  const bare = (text: string) => text.replace(/\s/g, "");
  // What goes to the cursor: the result, a variable's name, or a function's with its parenthesis open.
  const given = name?.includes("(") ? name.slice(0, name.indexOf("(") + 1) : (name ?? value);
  const again = t("calculator.reuseExpression", { value: line.expression });
  return (
    <li>
      <Button className="calc-again" aria-label={again} title={again} onClick={() => replace(line.expression)}>
        <Icon svg={editIcon} small />
      </Button>
      {/* Not a <button>, whose text can't be selected to copy it. */}
      <div
        role="button"
        tabIndex={0}
        aria-description={t("calculator.reuse", { value: given })}
        className="calc-line"
        onClick={() => {
          if (getSelection()?.isCollapsed !== false) write(given);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          write(given);
        }}
      >
        {name && <span className="calc-name">{name}</span>}
        <span className="calc-expression">{bare(expression) !== bare(value) && prettyExpression(expression)}</span>
        <span className="calc-sign">{rounded ? "≈" : "="}</span>
        <span className="calc-value" title={rounded ? value : undefined}>
          {text}
        </span>
      </div>
    </li>
  );
}

/** Exactly what is selected, as it reads: a line per calculation, its pieces apart. */
function copyLines(event: ClipboardEvent<HTMLOListElement>) {
  const selection = getSelection();
  if (!selection || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  const lines = [...event.currentTarget.querySelectorAll("li")]
    .filter((line) => range.intersectsNode(line))
    .map((line) => {
      const part = document.createRange();
      part.selectNodeContents(line);
      if (line.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
      if (line.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
      const texts = document.createTreeWalker(part.cloneContents(), NodeFilter.SHOW_TEXT);
      const pieces: string[] = [];
      while (texts.nextNode()) pieces.push(texts.currentNode.textContent!.trim());
      return pieces.filter(Boolean).join(" ");
    })
    .filter(Boolean);
  if (!lines.length) return;
  event.preventDefault();
  event.clipboardData.setData("text/plain", lines.join("\n"));
}
