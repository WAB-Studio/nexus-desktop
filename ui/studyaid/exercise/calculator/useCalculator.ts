// What the calculator has written, its cursor, and what it knows: the exercise's modules, the calculations kept by the
// server and the variables those left. It works here; only what Enter calculates is kept.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Calculation } from "studyaid-client/calculator";
import { useKept } from "../../../common/kept";
import { api, keys } from "../../data/client";
import { decimalSeparator, makeCalculator, type CalcError } from "../../lib/calculator";
import { ASSIGNMENT, deleteBack, insertAt, inWords, nameAtCaret, suggestions, toAscii, toShown, wordsOf, type Edit } from "../../lib/calculatorFormat";
import { useExercise } from "../contracts";

export function useCalculator() {
  const { detail, closed } = useExercise();
  const { t, i18n } = useTranslation("catalog");
  const { id } = detail.exercise;
  const modules = detail.screen.calculator;
  const decimal = decimalSeparator(i18n.language);
  const words = useMemo(() => wordsOf(modules, (word) => t(`calculatorKeys.${word}`)), [modules, t]);
  const calculator = useMemo(() => makeCalculator(modules, decimal, words), [modules, decimal, words]);
  const queries = useQueryClient();
  const history = useQuery({ queryKey: keys.calculations(id), queryFn: () => api.calculations(id) });

  /** With × ÷ −, as it shows; the calculator reads `text`. Kept: minimized, the card has nothing. */
  const [kept, setInput] = useKept<string>(`studyaid.calculation.${id}`);
  const input = kept ?? "";
  const text = toAscii(input);
  const [caret, setCaret] = useState(input.length);
  const [error, setError] = useState<CalcError | null>(null);
  /** The line of the history the input has, counted from the newest. */
  const [walked, setWalked] = useState(-1);
  const box = useRef<HTMLInputElement>(null);
  const nextCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = nextCaret.current;
    if (at === null) return;
    nextCaret.current = null;
    box.current!.focus();
    box.current!.setSelectionRange(at, at);
  });

  // In order, the history's assignments make its variables again.
  const scope = useMemo(() => {
    const variables = new Map<string, unknown>();
    for (const { expression } of history.data ?? []) if (ASSIGNMENT.test(expression)) calculator.evaluate(expression, variables);
    return variables;
  }, [history.data, calculator]);
  // On a copy of them: nothing is kept while typing.
  const live = useMemo(() => {
    const result = text.trim() ? calculator.evaluate(text, new Map(scope)) : null;
    return result?.ok ? result : null;
  }, [text, scope, calculator]);

  const apply = ({ value, caret }: Edit) => {
    nextCaret.current = caret;
    setInput(toShown(value));
    setCaret(caret);
    setError(null);
  };
  const replace = (value: string) => apply({ value, caret: value.length });
  const selection = () => [box.current!.selectionStart ?? input.length, box.current!.selectionEnd ?? input.length] as const;

  const add = useMutation({
    mutationFn: (calculation: { expression: string; result: string }) => api.addCalculation(id, calculation),
    onSuccess: (added) => queries.setQueryData<Calculation[]>(keys.calculations(id), (before) => [...(before ?? []), added]),
    // Not kept: it is back to be calculated again, unless another one is being written.
    onError: (_, { expression }) => box.current?.value === "" && replace(expression),
  });
  const typing = nameAtCaret(input, caret);
  const newestFirst = [...(history.data ?? [])].reverse();

  return {
    decimal,
    modules,
    /** An expression of the calculator's own, as the student reads its functions. */
    inWords: (expr: string) => inWords(expr, words),
    history,
    newestFirst,
    input,
    text,
    box,
    live,
    error,
    /** The names that what is being typed may be. */
    suggested: typing ? suggestions(modules, typing.name, words) : [],
    /** Typed by the student, who has the cursor where it goes. */
    type: ({ value, selectionStart }: HTMLInputElement) => {
      setWalked(-1);
      apply({ value, caret: selectionStart ?? value.length });
    },
    moved: ({ selectionStart }: HTMLInputElement) => setCaret(selectionStart ?? 0),
    /** At the cursor, instead of what is selected. */
    write: (text: string) => apply(insertAt(input, ...selection(), text)),
    back: () => apply(deleteBack(input, ...selection())),
    /** Instead of all there is. */
    replace,
    /** The name being typed, whole. */
    complete: (name: string) => typing && apply(insertAt(input, typing.start, typing.start + typing.name.length, name)),
    /** Back through the history, or forward to an empty input. */
    walk: (step: 1 | -1) => {
      const to = Math.max(-1, walked + step);
      if (to >= newestFirst.length) return;
      setWalked(to);
      replace(newestFirst[to]?.expression ?? "");
    },
    run: () => {
      const result = calculator.evaluate(text, scope);
      if (!result.ok) return setError(result.error);
      setError(null);
      if (closed) return;
      add.mutate({ expression: text.trim(), result: result.assigned ? `${result.assigned} = ${result.text}` : result.text });
      setWalked(-1);
      replace("");
    },
  };
}
export type CalculatorState = ReturnType<typeof useCalculator>;
