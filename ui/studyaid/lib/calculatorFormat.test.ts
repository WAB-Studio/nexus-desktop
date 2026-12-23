import { describe, expect, it } from "vitest";
import { CALCULATOR, CALCULATOR_MODULES } from "studyaid-client/calculator";
import { CATALOGS } from "studyaid-client/catalogs";
import { decimalSeparator, makeCalculator } from "./calculator";
import { deleteBack, fixFor, insertAt, keySpan, keysOf, listSeparator, nameAtCaret, padKeyAllowed, prettyExpression, roundResult, splitAssignment, suggestions, toAscii, toShown, wordsOf } from "./calculatorFormat";

describe("calculator display", () => {
  it("rounds a result to four significant digits and says when it did", () => {
    expect(roundResult("3.571428571", ".")).toEqual({ text: "3.571", rounded: true });
    expect(roundResult("3,571428571", ",")).toEqual({ text: "3,571", rounded: true });
    expect(roundResult("1234.5678", ".")).toEqual({ text: "1235", rounded: true });
    expect(roundResult("0.0012345678", ".")).toEqual({ text: "0.001235", rounded: true });
    expect(roundResult("9.99996", ".")).toEqual({ text: "10", rounded: true });
    expect(roundResult("1.234567e+15", ".")).toEqual({ text: "1.235e+15", rounded: true });
  });

  it("leaves alone what has nothing to drop", () => {
    for (const [text, decimal] of [["3.5", "."], ["11,2", ","], ["123456", "."], ["2026-12-18", "."], ["0xff", "."], ["1/2", "."], ["[2, 2, 3, 7]", "."], ["x", "."]] as const) {
      expect(roundResult(text, decimal)).toEqual({ text, rounded: false });
    }
  });

  it("rounds each number of a result with units, a list or a complex number", () => {
    expect(roundResult("14.28571429 m / s", ".")).toEqual({ text: "14.29 m / s", rounded: true });
    expect(roundResult("[1.333333333, 2]", ".")).toEqual({ text: "[1.333, 2]", rounded: true });
    expect(roundResult("2 + 1.666666667i", ".")).toEqual({ text: "2 + 1.667i", rounded: true });
  });

  it("splits an assignment's name from its value", () => {
    expect(splitAssignment("x = 11,2")).toEqual({ name: "x", value: "11,2" });
    expect(splitAssignment("7")).toEqual({ value: "7" });
  });

  it("writes the expression with ×, ÷ and −, but not inside a date or an exponent", () => {
    expect(prettyExpression("40 / (0.7 * 8) - 2")).toBe("40 ÷ (0.7 × 8) − 2");
    expect(prettyExpression("2e-6 * -3")).toBe("2e-6 × −3");
    expect(prettyExpression('days("2026-11-01", "2026-11-18")')).toBe('days("2026-11-01", "2026-11-18")');
  });
});

describe("calculator input", () => {
  it("shows × ÷ − in the input and reads the same calculation back", () => {
    expect(toShown("40 / (0.7 * 8) - 2")).toBe("40 ÷ (0.7 × 8) − 2");
    expect(toShown("40 ÷ (0.7 * 8)")).toBe("40 ÷ (0.7 × 8)");
    expect(toAscii("40 ÷ (0.7 × 8) − 2")).toBe("40 / (0.7 * 8) - 2");
    expect(toAscii(toShown('days("2026-11-01", "2026-11-18") - 2e-6'))).toBe('days("2026-11-01", "2026-11-18") - 2e-6');
    expect(toShown('days("2026-11-01"').length).toBe('days("2026-11-01"'.length);
  });

  it("gives a long label two cells of the keys' grid", () => {
    expect([keySpan("sin⁻¹"), keySpan("log₁₀"), keySpan("×10ⁿ"), keySpan("PAGO"), keySpan("redondear"), keySpan("перцентиль")]).toEqual([1, 1, 1, 1, 2, 2]);
  });
});

describe("calculator modules' keys", () => {
  it("shows a key two modules share once, in the first module's keys", () => {
    const calculus = keysOf(["arithmetic", "logarithms", "trigonometry", "rounding", "constants"]);
    const all = calculus.flatMap((g) => g.keys.map((k) => `${g.module}:${k.insert}`));
    expect(all.filter((k) => k.endsWith(":pi"))).toEqual(["trigonometry:pi"]);
    // The constant e stays: it reads «e», not «×10ⁿ», though both write «e».
    expect(all).toContain("constants:e");
    expect(all).toContain("arithmetic:e");
    // «→» is shared by magnitudes and units.
    expect(keysOf(["magnitudes", "units"]).flatMap((g) => g.keys.map((k) => k.insert)).filter((i) => i === " to ")).toHaveLength(1);
  });
});

describe("calculator pad", () => {
  // What each operator key writes, used the ways it can be: `%` as a percentage or between integers.
  const uses: Record<string, string[]> = { "÷": ["6 / 3"], "×": ["6 * 3"], "+": ["6 + 3"], "−": ["-4"], "%": ["15%", "7 % 3"] };

  it("enables an operator key exactly when the modules' calculator reads it", () => {
    for (const m of CALCULATOR_MODULES) {
      const calc = makeCalculator([m]);
      for (const [key, exprs] of Object.entries(uses)) {
        const reads = exprs.some((e) => calc.evaluate(e, new Map()).ok);
        expect(padKeyAllowed(key, [m]), `${m} ${key}`).toBe(reads);
      }
    }
  });

  it("disables ÷ × + without arithmetic and keeps them with it", () => {
    expect(["÷", "×", "+", "%"].map((k) => padKeyAllowed(k, ["statistics"]))).toEqual([false, false, false, false]);
    expect(padKeyAllowed("%", ["integers"])).toBe(true);
    expect(padKeyAllowed("−", ["statistics"])).toBe(true);
    expect(["÷", "×", "+", "%"].every((k) => padKeyAllowed(k, ["statistics", "arithmetic"]))).toBe(true);
    for (const k of ["7", "(", "back", "decimal", "equals"]) expect(padKeyAllowed(k, ["dates"]), k).toBe(true);
  });
});

describe("calculator separators", () => {
  it("takes the decimal and list separators from the language", () => {
    expect([decimalSeparator("en"), listSeparator(decimalSeparator("en"))]).toEqual([".", ","]);
    for (const lng of ["es", "fr", "it", "ru"]) expect([decimalSeparator(lng), listSeparator(decimalSeparator(lng))], lng).toEqual([",", ";"]);
  });
});

describe("calculator keys", () => {
  it("writes at the cursor, replacing the selection", () => {
    expect(insertAt("2+3", 1, 1, "0")).toEqual({ value: "20+3", caret: 2 });
    expect(insertAt("2+3", 0, 3, "sqrt(")).toEqual({ value: "sqrt(", caret: 5 });
    expect(insertAt("", 0, 0, "ln(")).toEqual({ value: "ln(", caret: 3 });
  });

  it("deletes the character before the cursor, or the selection", () => {
    expect(deleteBack("123", 3, 3)).toEqual({ value: "12", caret: 2 });
    expect(deleteBack("123", 0, 0)).toEqual({ value: "123", caret: 0 });
    expect(deleteBack("12345", 1, 4)).toEqual({ value: "15", caret: 1 });
  });

  it("gives every module 2 to 4 keys (trigonometry up to 8), each making a calculation that runs with that module", () => {
    const filled: Record<string, string> = {
      "abs(": "abs(-2)", e: "2e3", "^2": "3^2", "^": "2^3", "sqrt(": "sqrt(4)", "cbrt(": "cbrt(8)", "ln(": "ln(2)", "log10(": "log10(100)", "log2(": "log2(8)", "exp(": "exp(1)",
      "round(": "round(2.5)", "ceil(": "ceil(2.1)", "floor(": "floor(2.9)", "sin(": "sin(1)", "cos(": "cos(1)", "tan(": "tan(1)", pi: "pi", "asin(": "asin(0.5)",
      "acos(": "acos(0.5)", "atan(": "atan(1)", " deg": "30 deg", " mod ": "7 mod 3", "gcd(": "gcd(4, 6)", "lcm(": "lcm(4, 6)", "factors(": "factors(12)", "!": "4!",
      "combinations(": "combinations(5, 2)", "permutations(": "permutations(5, 2)", "mean(": "mean(1, 2)", "median(": "median(1, 2)", "mode(": "mode(1, 1, 2)", "sum(": "sum(1, 2)",
      "std(": "std(1, 2)", "variance(": "variance(1, 2)", "quantileSeq([": "quantileSeq([1, 2], 0.5)", "normcdf(": "normcdf(1)", "norminv(": "norminv(0.5)",
      "binompdf(": "binompdf(1, 2, 0.5)", "poissonpdf(": "poissonpdf(1, 2)", "0b": "0b101", "0x": "0xff", "bin(": "bin(5)", "hex(": "hex(255)", k: "2k", M: "2M",
      " GB": "2 GB", " to ": "2 GB to MB", " m": "2 m", " kg": "2 kg", " s": "2 s", gravity: "gravity", speedOfLight: "speedOfLight", i: "i", "re(": "re(i)",
      "im(": "im(i)", "conj(": "conj(i)", "[": "[1, 2]", "det(": "det([1, 2; 3, 4])", "inv(": "inv([2, 0; 0, 4])", "transpose(": "transpose([1, 2])", "/": "1/3", "1/": "1/3",
      "pmt(": "pmt(0.01, 12, 1000)", "fv(": "fv(0.01, 12, -10)", "pv(": "pv(0.01, 12, -10)", "irr(": "irr(-100, 60, 60)", 'days("': 'days("2026-11-01", "2026-11-18")',
      'addDays("': 'addDays("2026-11-18", 3)', 'workdays("': 'workdays("2026-11-16", "2026-11-20")', '"': 'days("2026-11-01", "2026-11-18")',
    };
    for (const m of CALCULATOR_MODULES) {
      expect(CALCULATOR[m].keys.length, m).toBeGreaterThanOrEqual(2);
      expect(CALCULATOR[m].keys.length, m).toBeLessThanOrEqual(m === "trigonometry" ? 8 : 4);
      const c = makeCalculator(m === "units" ? ["arithmetic", "units"] : m === "constants" ? ["arithmetic", "constants"] : ["arithmetic", m]);
      for (const k of CALCULATOR[m].keys) {
        const expr = filled[k.insert];
        expect(expr, `${m}: ${k.insert}`).toBeDefined();
        const r = c.evaluate(expr!, new Map());
        expect(r.ok, `${m}: ${expr} ${r.ok ? "" : JSON.stringify(r.error)}`).toBe(true);
      }
    }
  });
});

describe("calculator words", () => {
  it("reads what every key says and writes in every language, as well as mathjs's name", () => {
    for (const [lng, { catalog }] of Object.entries(CATALOGS)) {
      const keys = (catalog as { calculatorKeys: Record<string, string> }).calculatorKeys;
      const words = wordsOf(CALCULATOR_MODULES, (word) => keys[word]!);
      const calc = makeCalculator(CALCULATOR_MODULES, decimalSeparator(lng), words);
      for (const [name, word] of words) {
        const [mathjs, ...own] = [name, word, word.toLowerCase()].map((typed) => calc.evaluate(`${typed}(3; 1; 2; 1)`, new Map()));
        for (const result of own) expect(result, `${lng} ${word}`).toEqual(mathjs);
      }
      expect(words.has("mean")).toBe(true);
    }
  });

  it("suggests them, and leaves the student's own function with its name", () => {
    const words = new Map([["mean", "media"], ["median", "mediana"]]);
    expect(suggestions(["statistics"], "media", words).map((s) => s.name)).toEqual(["mediana"]);
    expect(suggestions(["statistics"], "mea", words).map((s) => s.name)).toEqual(["media"]);
    const scope = new Map();
    makeCalculator(["arithmetic"]).evaluate("media(x) = 2x", scope);
    expect(makeCalculator(["arithmetic", "statistics"], ".", words).evaluate("media(4)", scope)).toMatchObject({ ok: true, text: "8" });
  });
});

describe("calculator fixes and suggestions", () => {
  it("offers the one reading of a refused calculation", () => {
    const es = makeCalculator(["arithmetic"], ",").evaluate("1.000 * 3", new Map());
    expect(!es.ok && fixFor(es.error, "1.000 * 3")).toEqual({ shown: "1000", value: "1000 * 3" });
    const en = makeCalculator(["arithmetic"], ".").evaluate("0,7 * 8", new Map());
    expect(!en.ok && fixFor(en.error, "0,7 * 8")).toEqual({ shown: "0.7", value: "0.7 * 8" });
    expect(fixFor({ code: "notAllowed", name: "sqrt" }, "sqrt(2)")).toBeNull();
  });

  it("finds the name being typed and suggests the modules' functions for it", () => {
    expect(nameAtCaret("2 * me", 6)).toEqual({ name: "me", start: 4 });
    expect(nameAtCaret("2e", 2)).toBeNull();
    expect(nameAtCaret("2 + ", 4)).toBeNull();
    expect(suggestions(["statistics"], "m").map((s) => s.name)).toEqual(["mean", "median", "mode", "min", "max"]);
    // At most five, and never the name already written whole.
    expect(suggestions(["statistics", "dispersion"], "m")).toHaveLength(5);
    expect(suggestions(["statistics"], "mean")).toEqual([]);
    expect(suggestions(["arithmetic"], "me")).toEqual([]);
    expect(suggestions(["constants"], "sp")).toEqual([{ name: "speedOfLight", call: false }]);
  });
});
