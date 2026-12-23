// The calculator's evaluator: mathjs, allowing only what the exercise's modules bring (studyaid-client/calculator).
// Every expression is parsed first and its tree checked: a node type, operator, function or symbol outside the
// modules is refused before anything runs, so mathjs's own `import`, `evaluate`, `parse`, `simplify` or
// `createUnit` are never reachable. Variables (`load = 40`) are kept in the scope the caller passes.

import { all, create, erf, type MathJsInstance, type MathNode } from "mathjs";
import { CALCULATOR, type CalculatorModule } from "studyaid-client/calculator";

export type CalcError =
  | { code: "empty" }
  | { code: "syntax" }
  /** With a decimal point, a comma between digits where the expression does not read: `0,7`. */
  | { code: "decimalPoint" }
  /** With a decimal comma, commas between digits that cannot all be decimals: `mean(1,2,3)`, `[1,2]`. */
  | { code: "separator" }
  /** With a decimal comma, a dot shaped like a thousands separator: `1.000`. */
  | { code: "thousands"; name: string }
  | { code: "notAllowed"; name: string }
  | { code: "notReal" }
  | { code: "tooLong"; max: number }
  /** Our date functions take `YYYY-MM-DD`. */
  | { code: "notDate"; value: string }
  /** `norminv` takes a probability strictly between 0 and 1. */
  | { code: "probability" }
  /** `irr` found no rate that makes the flows add up to 0. */
  | { code: "noRate" }
  /** `factors` takes an integer of 2 or more. */
  | { code: "factors" }
  /** What mathjs itself refused while evaluating, in its own words. */
  | { code: "failed"; message: string };

/** Thrown by our own functions: the error reaches the screen as its code, translated like the others. */
class CalcFailure extends Error {
  constructor(readonly error: CalcError) {
    super(error.code);
  }
}

export type CalcResult = { ok: true; text: string; assigned?: string; value: unknown } | { ok: false; error: CalcError };

// ---------- functions of our own ----------

const num = (x: unknown) => Number(x);
const DAY = 86_400_000;
const date = (s: unknown) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) throw new CalcFailure({ code: "notDate", value: String(s) });
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!);
};
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const flat = (xs: unknown[]): number[] => xs.flatMap((x) => (Array.isArray(x) ? flat(x) : x && typeof x === "object" && "toArray" in x ? flat((x as { toArray: () => unknown[] }).toArray()) : [num(x)]));

const normcdf = (x: unknown, mu: unknown = 0, sigma: unknown = 1) => 0.5 * (1 + (erf((num(x) - num(mu)) / (num(sigma) * Math.SQRT2)) as number));
/** The inverse of the normal's cumulative distribution (Acklam's rational approximation, then one Newton step). */
function norminv(p: unknown, mu: unknown = 0, sigma: unknown = 1): number {
  const q = num(p);
  if (!(q > 0 && q < 1)) throw new CalcFailure({ code: "probability" });
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const dd = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  let z: number;
  if (q < lo) {
    const r = Math.sqrt(-2 * Math.log(q));
    z = (((((c[0]! * r + c[1]!) * r + c[2]!) * r + c[3]!) * r + c[4]!) * r + c[5]!) / ((((dd[0]! * r + dd[1]!) * r + dd[2]!) * r + dd[3]!) * r + 1);
  } else if (q <= 1 - lo) {
    const r = q - 0.5;
    const s = r * r;
    z = ((((((a[0]! * s + a[1]!) * s + a[2]!) * s + a[3]!) * s + a[4]!) * s + a[5]!) * r) / (((((b[0]! * s + b[1]!) * s + b[2]!) * s + b[3]!) * s + b[4]!) * s + 1);
  } else {
    const r = Math.sqrt(-2 * Math.log(1 - q));
    z = -(((((c[0]! * r + c[1]!) * r + c[2]!) * r + c[3]!) * r + c[4]!) * r + c[5]!) / ((((dd[0]! * r + dd[1]!) * r + dd[2]!) * r + dd[3]!) * r + 1);
  }
  const e = normcdf(z) - q;
  z -= (e * Math.sqrt(2 * Math.PI)) / Math.exp((-z * z) / 2);
  return num(mu) + num(sigma) * z;
}
const choose = (n: number, k: number) => {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
};
const binompdf = (k: unknown, n: unknown, p: unknown) => choose(num(n), num(k)) * num(p) ** num(k) * (1 - num(p)) ** (num(n) - num(k));
const binomcdf = (k: unknown, n: unknown, p: unknown) => Array.from({ length: Math.floor(num(k)) + 1 }, (_, i) => binompdf(i, n, p)).reduce((s, x) => s + x, 0);
const poissonpdf = (k: unknown, lambda: unknown) => {
  let r = Math.exp(-num(lambda));
  for (let i = 1; i <= num(k); i++) r *= num(lambda) / i;
  return r;
};
const poissoncdf = (k: unknown, lambda: unknown) => Array.from({ length: Math.floor(num(k)) + 1 }, (_, i) => poissonpdf(i, lambda)).reduce((s, x) => s + x, 0);

/** Excel's conventions: money paid out is negative; `type` 0 pays at the end of each period. */
const fv = (rate: unknown, n: unknown, pmt: unknown, pv: unknown = 0) => {
  const [r, k, p, v] = [num(rate), num(n), num(pmt), num(pv)];
  return r === 0 ? -(v + p * k) : -(v * (1 + r) ** k + (p * ((1 + r) ** k - 1)) / r);
};
const pv = (rate: unknown, n: unknown, pmt: unknown, fvx: unknown = 0) => {
  const [r, k, p, f] = [num(rate), num(n), num(pmt), num(fvx)];
  return r === 0 ? -(f + p * k) : -(f + (p * ((1 + r) ** k - 1)) / r) / (1 + r) ** k;
};
const pmt = (rate: unknown, n: unknown, pvx: unknown, fvx: unknown = 0) => {
  const [r, k, v, f] = [num(rate), num(n), num(pvx), num(fvx)];
  return r === 0 ? -(v + f) / k : (-(v * (1 + r) ** k + f) * r) / ((1 + r) ** k - 1);
};
/** Net present value of flows at the end of periods 1, 2…; put the initial investment outside: `-1000 + npv(0.1, 300, 400, 500)`. */
const npv = (rate: unknown, ...flows: unknown[]) => flat(flows).reduce((s, x, i) => s + x / (1 + num(rate)) ** (i + 1), 0);
/** Internal rate of return of flows from period 0 (bisection between -99 % and 1000 %). */
function irr(...flows: unknown[]): number {
  const xs = flat(flows);
  const at = (r: number) => xs.reduce((s, x, i) => s + x / (1 + r) ** i, 0);
  let lo = -0.99;
  let hi = 10;
  if (at(lo) * at(hi) > 0) throw new CalcFailure({ code: "noRate" });
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (at(lo) * at(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/** Prime factors, with repetition: factors(84) is [2, 2, 3, 7]. */
function factors(n: unknown): number[] {
  let x = num(n);
  if (!Number.isInteger(x) || x < 2) throw new CalcFailure({ code: "factors" });
  const out: number[] = [];
  for (let p = 2; p * p <= x; p++) while (x % p === 0) out.push(p), (x /= p);
  if (x > 1) out.push(x);
  return out;
}

const days = (from: unknown, to: unknown) => Math.round((date(to) - date(from)) / DAY);
const addDays = (from: unknown, n: unknown) => iso(date(from) + num(n) * DAY);
/** Working days (Monday to Friday) from `from` to `to`, both included. */
function workdays(from: unknown, to: unknown): number {
  const [a, b] = [date(from), date(to)];
  let count = 0;
  for (let t = Math.min(a, b); t <= Math.max(a, b); t += DAY) if (![0, 6].includes(new Date(t).getUTCDay())) count++;
  return a <= b ? count : -count;
}

const OURS = {
  ln: (x: unknown) => Math.log(num(x)),
  normcdf, norminv, binompdf, binomcdf, poissonpdf, poissoncdf,
  fv, pv, pmt, npv, irr, factors, days, addDays, workdays,
};

// ---------- the evaluator ----------

const MAX_LENGTH = 500;
/** Always allowed: the nodes of a plain expression, an array, and assigning a variable (defining a function only with `defines`). */
const NODES = new Set(["ConstantNode", "SymbolNode", "OperatorNode", "ParenthesisNode", "FunctionNode", "ArrayNode", "AssignmentNode"]);
/** A sign is not arithmetic: `-4` is allowed in any module. */
const SIGNS = new Set(["unaryMinus", "unaryPlus"]);

interface Allowed {
  functions: Set<string>;
  operators: Set<string>;
  symbols: Set<string>;
  units: ModuleUnits;
  suffixes: boolean;
  exact: boolean;
  strings: boolean;
  complex: boolean;
  defines: boolean;
}
type ModuleUnits = { all: boolean; data: boolean; angle: boolean };

function allowedOf(modules: readonly CalculatorModule[]): Allowed {
  const specs = modules.map((m) => CALCULATOR[m]);
  return {
    functions: new Set(specs.flatMap((s) => s.functions)),
    operators: new Set(specs.flatMap((s) => s.operators ?? [])),
    symbols: new Set(specs.flatMap((s) => s.symbols ?? [])),
    units: { all: specs.some((s) => s.units === "all"), data: specs.some((s) => s.units === "data"), angle: specs.some((s) => s.units === "angle") },
    suffixes: specs.some((s) => s.suffixes),
    exact: specs.some((s) => s.exact),
    strings: specs.some((s) => s.strings),
    complex: specs.some((s) => s.complex),
    defines: specs.some((s) => s.defines),
  };
}

function instance(fractions: boolean, complex: boolean): MathJsInstance {
  const m = create(all!, { predictable: !complex, ...(fractions && { number: "Fraction" as const }) });
  m.import(OURS, { override: true });
  return m;
}

/** The student's decimal separator, from their language (shared with the server's math checker). */
export { decimalSeparator } from "studyaid-client/i18n";

/**
 * The expression as mathjs reads it. With a decimal comma, a comma between digits is the decimal point and
 * arguments are separated with `;` (as in a spreadsheet); outside brackets `;` always separates arguments.
 * With the suffixes, `40k` is `(40*1e3)`. `**` is a power, as in Python.
 */
export function normalize(expr: string, decimal: "." | ",", suffixes: boolean): string {
  let s = (decimal === "," ? expr.replace(/(\d),(\d)/g, "$1.$2") : expr).replaceAll("**", "^");
  let depth = 0;
  s = [...s].map((ch) => (ch === "[" ? (depth++, ch) : ch === "]" ? (depth--, ch) : ch === ";" && depth <= 0 ? "," : ch)).join("");
  if (suffixes) s = s.replace(/(\d(?:[\d.]*\d)?(?:e[+-]?\d+)?)([kMGT])(?![A-Za-z0-9_])/g, (_, n: string, k: string) => `(${n}*1e${{ k: 3, M: 6, G: 9, T: 12 }[k]})`);
  return s;
}

/** An expression written with a decimal point, as a student with a decimal comma writes it: `max(2.5, 1)` is `max(2,5; 1)`. Inside brackets `,` stays (`;` starts a row). */
export function localize(expr: string, decimal: "." | ","): string {
  if (decimal === ".") return expr;
  let depth = 0;
  const s = [...expr].map((ch) => (ch === "[" ? (depth++, ch) : ch === "]" ? (depth--, ch) : ch === "," && depth <= 0 ? ";" : ch)).join("");
  return s.replace(/(\d)\.(\d)/g, "$1,$2");
}

/**
 * With a decimal comma, what would be read silently as something else: `mean(1,2,3)` as `mean(1.2, 3)`, `[1,2]` as a
 * list of one number, `1.000` as the number 1. Null when nothing is ambiguous.
 */
function misread(expr: string, decimal: "." | ","): CalcError | null {
  if (decimal === ".") return null;
  if (/\d,\d+,\d/.test(expr)) return { code: "separator" };
  let depth = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i]!;
    if (ch === "[") depth++;
    else if (ch === "]") depth--;
    else if (ch === "," && depth > 0 && /\d/.test(expr[i - 1] ?? "") && /\d/.test(expr[i + 1] ?? "")) return { code: "separator" };
  }
  const thousands = /(?<![\d.,])[1-9]\d{0,2}(?:\.\d{3})+(?![\d.,])/.exec(expr);
  return thousands ? { code: "thousands", name: thousands[0] } : null;
}

export interface Calculator {
  evaluate(expr: string, scope: Map<string, unknown>): CalcResult;
}

/** `words`: the student's own names of the functions (calculatorFormat's `wordsOf`), read as well as mathjs's. */
export function makeCalculator(modules: readonly CalculatorModule[], decimal: "." | "," = ".", words: ReadonlyMap<string, string> = new Map()): Calculator {
  const allowed = allowedOf(modules);
  const named = new Map([...words].map(([name, word]) => [word.toLowerCase(), name]));
  /** A function the student defined keeps its name. */
  const inMathjs = (expr: string, scope: Map<string, unknown>) =>
    expr.replace(/[\p{L}_][\p{L}\w.]*(?=\()/gu, (word) => (scope.has(word) ? word : (named.get(word.toLowerCase()) ?? word)));
  const plain = instance(false, allowed.complex);
  const exact = allowed.exact ? instance(true, allowed.complex) : null;

  const unitKind = (name: string): "data" | "angle" | "other" | null => {
    if (!plain.Unit.isValuelessUnit(name)) return null;
    const u = plain.unit(name);
    if (u.equalBase(plain.unit("bit"))) return "data";
    if (u.equalBase(plain.unit("rad"))) return "angle";
    return "other";
  };
  const unitAllowed = (name: string) => {
    const k = unitKind(name);
    if (!k) return false;
    return allowed.units.all || (k === "data" && allowed.units.data) || (k === "angle" && allowed.units.angle);
  };

  /** The first thing in the tree outside the modules, or null. */
  function refused(root: MathNode, scope: Map<string, unknown>): string | null {
    const assigned = root.type === "AssignmentNode" ? (root as unknown as { object: MathNode }).object : null;
    if (assigned && assigned.type !== "SymbolNode") return "=";
    const defined = root.type === "FunctionAssignmentNode" ? (root as unknown as { name: string; params: string[] }) : null;
    if (defined && !allowed.defines) return "=";
    if (defined && (allowed.functions.has(defined.name) || allowed.symbols.has(defined.name))) return defined.name;
    const params = new Set(defined?.params);
    let bad: string | null = null;
    root.traverse((node, _path, parent) => {
      if (bad) return;
      if (node === root && defined) return;
      if (!NODES.has(node.type)) bad = node.type.replace(/Node$/, "");
      else if (node.type === "AssignmentNode" && node !== root) bad = "=";
      else if (node.type === "OperatorNode") {
        const op = node as unknown as { fn: string; op: string; implicit?: boolean };
        // `30 deg` and `5 km` multiply implicitly: allowed wherever units are.
        const unitProduct = op.implicit && op.fn === "multiply" && (allowed.units.all || allowed.units.data || allowed.units.angle);
        if (!SIGNS.has(op.fn) && !allowed.operators.has(op.fn) && !unitProduct) bad = op.op;
      } else if (node.type === "FunctionNode") {
        const fn = (node as unknown as { fn: MathNode }).fn;
        const name = fn.type === "SymbolNode" ? (fn as unknown as { name: string }).name : null;
        // A function the student defined, never inside its own definition: it would call itself forever.
        const own = name !== null && name !== defined?.name && typeof scope.get(name) === "function";
        if (!name || (!own && (!allowed.functions.has(name) || scope.has(name)))) bad = name ?? "()";
      } else if (node.type === "ConstantNode") {
        if (typeof (node as unknown as { value: unknown }).value === "string" && !allowed.strings) bad = '"…"';
      } else if (node.type === "SymbolNode") {
        const name = (node as unknown as { name: string }).name;
        const isFunctionName = parent?.type === "FunctionNode" && (parent as unknown as { fn: MathNode }).fn === node;
        if (isFunctionName || node === assigned) return;
        if (params.has(name) || scope.has(name) || allowed.symbols.has(name) || unitAllowed(name)) return;
        bad = name;
      }
    });
    return bad;
  }

  function format(m: MathJsInstance, value: unknown): string {
    const text = typeof value === "string" ? value : m.format(value, { precision: 10, lowerExp: -6, upperExp: 12 });
    return decimal === "," ? text.replace(/(\d)\.(\d)/g, "$1,$2") : text;
  }

  return {
    evaluate(expr, scope) {
      const source = normalize(inMathjs(expr.trim(), scope), decimal, allowed.suffixes);
      if (!source) return { ok: false, error: { code: "empty" } };
      if (source.length > MAX_LENGTH) return { ok: false, error: { code: "tooLong", max: MAX_LENGTH } };
      const ambiguous = misread(expr, decimal);
      if (ambiguous) return { ok: false, error: ambiguous };
      let tree: MathNode;
      try {
        tree = plain.parse(source);
      } catch {
        return { ok: false, error: { code: decimal === "." && /\d,\d/.test(source) ? "decimalPoint" : "syntax" } };
      }
      const bad = refused(tree, scope);
      if (bad) return { ok: false, error: { code: "notAllowed", name: bad } };
      const run = (m: MathJsInstance) => {
        const local = new Map(scope);
        const value: unknown = m.parse(source).compile().evaluate(local);
        return { value, local };
      };
      let out: { value: unknown; local: Map<string, unknown>; m: MathJsInstance };
      try {
        out = exact ? (() => { try { return { ...run(exact), m: exact }; } catch { return { ...run(plain), m: plain }; } })() : { ...run(plain), m: plain };
      } catch (err) {
        return { ok: false, error: err instanceof CalcFailure ? err.error : { code: "failed", message: (err as Error).message } };
      }
      if (typeof out.value === "number" && Number.isNaN(out.value)) return { ok: false, error: { code: "notReal" } };
      if (typeof out.value === "function" && tree.type !== "FunctionAssignmentNode") return { ok: false, error: { code: "syntax" } };
      for (const [k, v] of out.local) scope.set(k, v);
      if (tree.type === "FunctionAssignmentNode") {
        const { name, params } = tree as unknown as { name: string; params: string[] };
        return { ok: true, value: out.value, text: expr.slice(expr.indexOf("=") + 1).trim(), assigned: `${name}(${params.join(", ")})` };
      }
      const name = tree.type === "AssignmentNode" ? ((tree as unknown as { object: { name: string } }).object.name) : undefined;
      return { ok: true, value: out.value, text: format(out.m, out.value), ...(name && { assigned: name }) };
    },
  };
}
