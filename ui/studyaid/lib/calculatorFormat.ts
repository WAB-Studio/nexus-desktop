// What the calculator's screen shows and writes, apart from evaluating (calculator.ts): results rounded for
// reading, the expression with ×, ÷ and −, the keys' text at the cursor, the fix for a refused calculation and the
// functions suggested while a name is typed.

import { CALCULATOR, type CalculatorKey, type CalculatorModule } from "studyaid-client/calculator";
import type { CalcError } from "./calculator";

/** Between a function's values: `;` where the comma is the decimal separator (as in a spreadsheet), else `,`. */
export const listSeparator = (decimal: "." | ","): ";" | "," => (decimal === "," ? ";" : ",");

/** The significant digits a result shows; the full value stays in its title. */
const DIGITS = 4;

/**
 * One number of a result rounded to keep about four significant digits: never fewer integer digits (123456 stays),
 * and a number below 1 keeps four significant ones (0.001235). Null when nothing is dropped.
 */
function roundNumber(int: string, frac: string, exp: string | undefined): string | null {
  const value = Number(`${int}.${frac}`);
  let out: string;
  if (exp !== undefined || int !== "0") {
    const intDigits = exp !== undefined ? 1 : int.replace(/^0+/, "").length;
    out = value.toFixed(Math.max(0, DIGITS - intDigits));
  } else {
    out = value.toPrecision(DIGITS);
  }
  if (out.includes(".")) out = out.replace(/0+$/, "").replace(/\.$/, "");
  // Rounding to the same digits (3.5 stays 3.5) drops nothing.
  const kept = out.split(".")[1] ?? "";
  const original = frac.replace(/0+$/, "");
  return original.length > kept.length || (original.length === kept.length && Number(out) !== value) ? out : null;
}

/**
 * A result as the history and the live result show it: each decimal number rounded to four significant digits.
 * `rounded` says whether a digit was dropped (the screen then shows «≈» and the full value in a title). Hexadecimal,
 * binary, dates, fractions and integers stay as they are.
 */
export function roundResult(text: string, decimal: "." | ","): { text: string; rounded: boolean } {
  const d = decimal === "," ? "," : "\\.";
  const number = new RegExp(`(?<![\\w.,])(\\d+)${d}(\\d+)(?:e([+-]?\\d+))?(?=i(?!\\w)|(?![\\w(]))`, "g");
  let rounded = false;
  const out = text.replace(number, (whole, int: string, frac: string, exp: string | undefined) => {
    const r = roundNumber(int, frac, exp);
    if (r === null) return whole;
    rounded = true;
    const local = decimal === "," ? r.replace(".", ",") : r;
    return exp === undefined ? local : `${local}e${exp}`;
  });
  return { text: out, rounded };
}

/** A stored result, `x = 11.2` for an assignment: the name apart from its value. */
/** `load = 40` or `f(n) = n^2`: a line that defines a variable or a function. */
export const ASSIGNMENT = /^\s*[A-Za-z_]\w*\s*(?:\([^)]*\))?\s*=(?!=)\s*/;

export function splitAssignment(result: string): { name?: string; value: string } {
  const m = /^([A-Za-z_]\w*(?:\([^)]*\))?) = ([\s\S]*)$/.exec(result);
  return m ? { name: m[1]!, value: m[2]! } : { value: result };
}

/** The expression as the history shows it: `*` as ×, `/` as ÷ and `-` as −, outside the quotes of a date. */
export function prettyExpression(expr: string): string {
  return expr
    .split(/("[^"]*")/)
    .map((piece, i) => (i % 2 ? piece : piece.replace(/\*/g, "×").replace(/\//g, "÷").replace(/(?<!\d[eE])-/g, "−")))
    .join("");
}

export interface Edit {
  value: string;
  caret: number;
}

/** `text` written at the cursor, replacing the selection. */
export function insertAt(value: string, start: number, end: number, text: string): Edit {
  return { value: value.slice(0, start) + text + value.slice(end), caret: start + text.length };
}

/** The key ⌫: deletes the selection, or the character before the cursor. */
export function deleteBack(value: string, start: number, end: number): Edit {
  if (start !== end) return { value: value.slice(0, start) + value.slice(end), caret: start };
  if (start === 0) return { value, caret: 0 };
  return { value: value.slice(0, start - 1) + value.slice(start), caret: start - 1 };
}

/** What the calculator reads from what the input shows: × ÷ − are `*`, `/` and `-`. */
export const toAscii = (shown: string): string => shown.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-");

/** The input as it shows a calculation: the same text with × ÷ −, one character for one, so the cursor stays put. */
export const toShown = (text: string): string => prettyExpression(toAscii(text));

/**
 * The operators a key of the pad writes, by mathjs's name (`CALCULATOR[m].operators`): `%` is a percentage (a
 * division) or, between integers, `mod`. The other pad keys are always there: `−` is also a sign, allowed in every
 * module (calculator.ts).
 */
const PAD_OPERATORS: Readonly<Record<string, readonly string[]>> = { "÷": ["divide"], "×": ["multiply"], "+": ["add"], "%": ["divide", "mod"] };

/** Whether a key of the pad writes something the modules' calculator reads; one that does not is shown disabled. */
export function padKeyAllowed(key: string, modules: readonly CalculatorModule[]): boolean {
  const needs = PAD_OPERATORS[key];
  return !needs || modules.some((m) => CALCULATOR[m].operators?.some((op) => needs.includes(op)));
}

/** Super- and subscripts take little room: `sin⁻¹` and `log₁₀` fit in one cell. */
const SMALL = /[⁰¹²³⁴⁵⁶⁷⁸⁹⁻ⁿʸˣ₀₁₂₃₄₅₆₇₈₉]/g;

/** How many cells of the keys' grid a label takes: one up to four letters, two up to eleven, else three. */
export function keySpan(label: string): 1 | 2 | 3 {
  const n = [...label.replace(SMALL, "")].length;
  return n <= 4 ? 1 : n <= 11 ? 2 : 3;
}

/**
 * The fix of a refused calculation, when there is only one way to read it: `1.000` with a decimal comma is 1000,
 * `0,7` with a decimal point is 0.7. Null when the student must choose.
 */
export function fixFor(error: CalcError, input: string): { shown: string; value: string } | null {
  if (error.code === "thousands") {
    const plain = error.name.replace(/\./g, "");
    return { shown: plain, value: input.replace(error.name, plain) };
  }
  if (error.code === "decimalPoint") {
    const value = input.replace(/(\d),(\d)/g, "$1.$2");
    const first = /\d+,\d+/.exec(input)?.[0];
    return value === input || !first ? null : { shown: first.replace(",", "."), value };
  }
  return null;
}

/** The modules' functions in the student's words, by mathjs's name: `mean` is `media`. Only those a key says and that can
 * be typed («+ días» can't). `wordOf` gives what the key says. */
export function wordsOf(modules: readonly CalculatorModule[], wordOf: (word: string) => string): ReadonlyMap<string, string> {
  const keys = modules.flatMap((m) => CALCULATOR[m].keys).flatMap((key) => ("word" in key ? [[/^\w+/.exec(key.insert)![0], wordOf(key.word)] as const] : []));
  return new Map(keys.filter(([, word]) => /^\p{L}/u.test(word)));
}

/** An expression with its functions in the student's words, as they read them on the keys. */
export const inWords = (expr: string, words: ReadonlyMap<string, string>) => expr.replace(/[A-Za-z]\w*(?=\()/g, (name) => words.get(name) ?? name);

/** The name being typed just before the cursor (`me` in `2 * me|`), or null. */
export function nameAtCaret(value: string, caret: number): { name: string; start: number } | null {
  const m = /[\p{L}_][\p{L}\w]*$/u.exec(value.slice(0, caret));
  if (!m || /\d/.test(value[m.index - 1] ?? "")) return null;
  return { name: m[0], start: m.index };
}

/** The functions, in the student's `words`, and the constants of the modules that start with what is typed in either name
 * (not what is already whole), at most `max`. */
export function suggestions(modules: readonly CalculatorModule[], typed: string, words: ReadonlyMap<string, string> = new Map(), max = 5): { name: string; call: boolean }[] {
  if (typed.length < 1) return [];
  const seen = new Set<string>();
  const out: { name: string; call: boolean }[] = [];
  for (const m of modules) {
    const spec = CALCULATOR[m];
    for (const [names, call] of [[spec.functions, true], [spec.symbols ?? [], false]] as const) {
      for (const name of names) {
        const word = words.get(name) ?? name;
        if (name === "to" || seen.has(name) || [name, word].includes(typed) || ![name, word].some((x) => x.toLowerCase().startsWith(typed.toLowerCase()))) continue;
        seen.add(name);
        out.push({ name: word, call });
      }
    }
  }
  return out.slice(0, max);
}

/**
 * The modules' keys in their order, each key once: one that two modules share (π in trigonometry and constants)
 * stays in the first one's. A key is the same when it writes the same and reads the same (`e` the constant is not
 * `×10ⁿ`, though both write `e`). A module left with no key is left out.
 */
export function keysOf(modules: readonly CalculatorModule[]): { module: CalculatorModule; keys: CalculatorKey[] }[] {
  const seen = new Set<string>();
  return modules.flatMap((module) => {
    const keys = CALCULATOR[module].keys.filter((k) => {
      const id = `${k.insert}\u0000${"symbol" in k ? k.symbol : `@${k.word}`}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    return keys.length ? [{ module, keys }] : [];
  });
}

/** A module whose examples pass several values to a function needs the list separator's key. */
export const takesLists = (m: CalculatorModule) => CALCULATOR[m].examples.some((x) => /\(.*,/.test(x));

/** The input's example: one of the modules' examples, by the turn the calculator was opened with. */
export function exampleFor(modules: readonly CalculatorModule[], turn: number): string {
  const pool = [...new Set(modules.flatMap((m) => CALCULATOR[m].examples))];
  return pool[turn % pool.length] ?? "";
}
