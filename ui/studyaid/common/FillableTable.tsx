// A table with blanks (lib/fillableTable.ts) drawn with a box per blank. In the statement of a part answered in text
// (a PartAnswerContext), the tables are that part's answer: each blank saves into the part's `final` as the student
// types, as the filled Markdown table, and the part shows no other box. Start here puts the whole statement in one such
// context, saving into STATEMENT_TABLES_FILE. Elsewhere they are drawn plain (StudyMarkdown).
import { createContext, Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { RichMarkdown } from "../../markdown/RichMarkdown";
import { anyFilled, emptyValues, filledMarkdown, onlyTables, readFilled, tableKey, type TableModel, type Values } from "../lib/fillableTable";
import { useLatest } from "../lib/useLatest";
import "./common.css";

export interface PartAnswer {
  /** The part's saved answer, which each table reads its blanks from when it appears. */
  final: string;
  readOnly: boolean;
  /**
   * False when the answer holds text that is not tables (written in the part's box before its tables were the
   * answer): the tables are then drawn plain, and the box keeps that text.
   */
  tables: boolean;
  /** A table appears, with what it writes into the answer; returns its removal. */
  register: (key: string, markdown: string) => () => void;
  /** A table changed: the answer becomes every table of the statement, in order. */
  write: (key: string, markdown: string) => void;
}

/** The statement of a part whose tables with blanks are its answer. */
export const PartAnswerContext = createContext<PartAnswer | null>(null);

/**
 * For a part's card: the context its statement renders in, and whether its tables are the whole answer (then the
 * card shows no box of its own). Whether they are is decided when the card appears, so emptying the box never
 * swaps it for the tables while the student is writing.
 */
export function usePartAnswer(final: string, readOnly: boolean, onFinal: (final: string) => void): { answer: PartAnswer; tableAnswer: boolean } {
  const tables = useRef(new Map<string, string>());
  const [count, setCount] = useState(0);
  const [asTables] = useState(() => onlyTables(final));
  const save = useLatest(onFinal);
  const register = useCallback((key: string, markdown: string) => {
    tables.current.set(key, markdown);
    setCount(tables.current.size);
    return () => {
      tables.current.delete(key);
      setCount(tables.current.size);
    };
  }, []);
  const write = useCallback((key: string, markdown: string) => {
    tables.current.set(key, markdown);
    save.current([...tables.current.values()].filter(Boolean).join("\n\n"));
  }, [save]);
  const answer = useMemo(() => ({ final, readOnly, tables: asTables, register, write }), [final, readOnly, asTables, register, write]);
  return { answer, tableAnswer: asTables && count > 0 };
}

const setValue = (values: Values, r: number, c: number, b: number, value: string): Values =>
  values.map((row, ri) => row.map((cell, ci) => (ri === r && ci === c ? cell.map((v, bi) => (bi === b ? value : v)) : cell)));

/** A table that is (part of) a part's answer: its blanks come from the saved answer and save into it as they change. */
export function AnswerTable({ model, before, answer }: { model: TableModel; before: TableModel; answer: PartAnswer }) {
  const key = tableKey(model);
  /** Read from an answer saved before cells kept their math: written again in today's form once mounted. */
  const [upgrade] = useState(() => readFilled(model, answer.final) === null && readFilled(before, answer.final) !== null);
  const [values, setValues] = useState<Values>(
    () => readFilled(model, answer.final) ?? readFilled(before, answer.final) ?? emptyValues(model),
  );
  const markdown = (v: Values) => (anyFilled(v) ? filledMarkdown(model, v) : "");
  const { register, write, readOnly } = answer;
  const current = useLatest(markdown(values));
  // Before paint, so the card hides its own box without showing it first; and again, with what is written by now, when
  // a hidden view is back.
  useLayoutEffect(() => register(key, current.current), [register, key, current]);
  // After every table of the statement is registered, as it writes them all.
  useEffect(() => {
    if (upgrade && !readOnly) write(key, current.current);
  }, [write, key, upgrade, readOnly, current]);
  return (
    <BlankGrid
      model={model}
      values={values}
      readOnly={readOnly}
      onChange={(r, c, b, value) => {
        const next = setValue(values, r, c, b, value);
        setValues(next);
        write(key, markdown(next));
      }}
    />
  );
}

/** A cell's fixed text: drawn again as Markdown only when it holds maths (`$…$`), else as it is. */
const Fixed = ({ text }: { text: string }) =>
  text.includes("$") ? <RichMarkdown text={text} math className="blank-table-text" /> : text;

interface GridProps {
  model: TableModel;
  values: Values;
  readOnly: boolean;
  onChange: (row: number, column: number, blank: number, value: string) => void;
}

function BlankGrid({ model, values, readOnly, onChange }: GridProps) {
  const { t } = useTranslation("exercise");
  return (
    <table className="blank-table">
      <thead>
        <tr>
          {model.header.map((title, i) => (
            <th key={i}>
              <Fixed text={title} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {model.rows.map((row, r) => (
          <tr key={r}>
            {row.map((parts, c) => (
              <td key={c}>
                {parts.length === 1 ? (
                  <Fixed text={parts[0]} />
                ) : (
                  <span className="blank-cell">
                    {parts.map((part, b) => (
                      <Fragment key={b}>
                        {part && (
                          <span>
                            <Fixed text={part} />
                          </span>
                        )}
                        {b < parts.length - 1 && (
                          <textarea
                            className="blank"
                            rows={1}
                            aria-label={t("table.cell", {
                              row: row[0]?.join(" ").trim() || r + 1,
                              column: model.header[c] || c + 1,
                            })}
                            value={values[r]?.[c]?.[b] ?? ""}
                            readOnly={readOnly}
                            onChange={(event) => onChange(r, c, b, event.target.value)}
                          />
                        )}
                      </Fragment>
                    ))}
                  </span>
                )}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
