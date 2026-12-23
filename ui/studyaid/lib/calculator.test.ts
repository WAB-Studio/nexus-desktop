import { describe, expect, it } from "vitest";
import { CALCULATOR, CALCULATOR_MODULES, type CalculatorModule } from "studyaid-client/calculator";
import { decimalSeparator, localize, makeCalculator, normalize, type CalcResult } from "./calculator";

const calc = (modules: CalculatorModule[], decimal: "." | "," = ".") => {
  const c = makeCalculator(modules, decimal);
  const scope = new Map<string, unknown>();
  return (expr: string): CalcResult => c.evaluate(expr, scope);
};
const text = (r: CalcResult) => (r.ok ? r.text : `ERR ${r.error.code}${"name" in r.error ? ` ${r.error.name}` : ""}`);

describe("calculator", () => {
  it("does arithmetic, percentages and scientific notation", () => {
    const c = calc(["arithmetic"]);
    expect(text(c("40 / (0.7 * 8)"))).toBe("7.142857143");
    expect(text(c("40/56 %"))).toBe("71.42857143");
    expect(text(c("100 + 10%"))).toBe("110");
    expect(text(c("2e6 / 4"))).toBe("500000");
    expect(text(c("2 ^ 10"))).toBe("1024");
    expect(text(c("2 ** 10"))).toBe("1024");
    expect(text(c("sqrt(16)"))).toBe("4");
  });

  it("refuses what the exercise's modules do not bring", () => {
    const c = calc(["arithmetic"]);
    expect(text(c("8 % 3"))).toBe("ERR notAllowed %");
    expect(text(c("5 km"))).toBe("ERR notAllowed km");
    expect(text(c("pi * 2"))).toBe("ERR notAllowed pi");
    expect(text(c("std(1, 2, 3)"))).toBe("ERR notAllowed std");
  });

  it("never reaches mathjs's dangerous functions, whatever the modules", () => {
    const c = calc([...CALCULATOR_MODULES]);
    for (const expr of ['import({}, {})', 'evaluate("1+1")', 'parse("1")', 'simplify("x+x")', 'derivative("x^2", "x")', 'createUnit("foo")', "f(x) = evaluate(x)", "a.b", "[1, 2][1]", "x > 1 ? 1 : 2"]) {
      const r = c(expr);
      expect(r.ok, expr).toBe(false);
    }
  });

  it("allows exactly the functions of each module", () => {
    for (const m of CALCULATOR_MODULES) {
      const c = makeCalculator([m]);
      for (const fn of CALCULATOR[m].functions) {
        const r = c.evaluate(`${fn}()`, new Map());
        if (!r.ok) expect(r.error.code, `${m}: ${fn}`).not.toBe("notAllowed");
      }
    }
  });

  it("keeps variables between calculations", () => {
    const c = calc(["arithmetic", "rounding"]);
    expect(c("load = 40")).toMatchObject({ ok: true, text: "40", assigned: "load" });
    expect(text(c("ceil(load / (0.7 * 8)) + 1"))).toBe("9");
    expect(text(c("other * 2"))).toBe("ERR notAllowed other");
  });

  it("keeps the functions the student defines, only with arithmetic and only on what the modules bring", () => {
    const c = calc(["arithmetic", "combinatorics"]);
    expect(c("f(n) = 50000n - n!")).toMatchObject({ ok: true, text: "50000n - n!", assigned: "f(n)" });
    expect(text(c("f(9)"))).toBe("87120");
    expect(text(c("f(10)"))).toBe("-3128800");
    expect(text(c("g(n) = n + q"))).toBe("ERR notAllowed q");
    expect(text(c("sqrt(x) = x"))).toBe("ERR notAllowed sqrt");
    expect(text(c("f(n) = f(n - 1)"))).toBe("ERR notAllowed f");
    expect(text(calc(["statistics"])("f(x) = x"))).toBe("ERR notAllowed =");
  });

  it("reads and writes the decimal comma, with ; between arguments", () => {
    const c = calc(["arithmetic", "statistics"], ",");
    expect(text(c("2,5 * 2"))).toBe("5");
    expect(text(c("1 / 4"))).toBe("0,25");
    expect(text(c("mean(1,5; 2,5)"))).toBe("2");
    expect(decimalSeparator("es")).toBe(",");
    expect(decimalSeparator("en")).toBe(".");
  });

  it("refuses with a decimal comma what it would otherwise read as something else", () => {
    const c = calc(["arithmetic", "statistics", "matrices"], ",");
    expect(text(c("40 / (0,7 * 8)"))).toBe("7,142857143");
    // These used to give 2,1, a one-column matrix and 2, without a word.
    expect(text(c("mean(1,2,3)"))).toBe("ERR separator");
    expect(text(c("det([1,2; 3,4])"))).toBe("ERR separator");
    expect(text(c("1.000 * 2"))).toBe("ERR thousands 1.000");
    expect(text(c("12.500 + 1"))).toBe("ERR thousands 12.500");
    expect(text(c("mean(1; 2; 3)"))).toBe("2");
    expect(text(c("mean(1, 2, 3)"))).toBe("2");
    expect(text(c("det([1, 2; 3, 4])"))).toBe("-2");
    expect(text(c("0.125 * 8"))).toBe("1");
    expect(text(c("3.14159 * 2"))).toBe("6,28318");
  });

  it("names the decimal point when a decimal comma does not read", () => {
    const c = calc(["arithmetic"]);
    expect(text(c("40 / (0,7 * 8)"))).toBe("ERR decimalPoint");
    expect(text(c("40 / (0.7 * 8"))).toBe("ERR syntax");
  });

  it("runs every module's examples with that module and arithmetic, with either separator, to the same result", () => {
    for (const m of CALCULATOR_MODULES) {
      const [withPoint, withComma] = [calc([m, "arithmetic"]), calc([m, "arithmetic"], ",")];
      for (const example of CALCULATOR[m].examples) {
        const point = withPoint(example);
        const comma = withComma(localize(example, ","));
        expect(point.ok, `${m}: ${example} → ${text(point)}`).toBe(true);
        expect(comma.ok && point.ok && comma.text === localize(point.text, ",").replace(/;/g, ","), `${m}: ${localize(example, ",")} → ${text(comma)}`).toBe(true);
      }
    }
    expect(localize("round(2.567, 2)", ",")).toBe("round(2,567; 2)");
    expect(localize("det([1.5, 2; 3, 4])", ",")).toBe("det([1,5, 2; 3, 4])");
  });

  it("understands the suffixes and data sizes of magnitudes", () => {
    const c = calc(["arithmetic", "magnitudes"]);
    expect(text(c("40k / 8"))).toBe("5000");
    expect(text(c("2 GB to MB"))).toBe("2000 MB");
    expect(text(c("5 km"))).toBe("ERR notAllowed km");
    expect(normalize("2GB + 3k", ".", true)).toBe("2GB + (3*1e3)");
  });

  it("brings units, angles, logarithms, integers and bases", () => {
    expect(text(calc(["arithmetic", "units"])("90 km/h to m/s"))).toBe("25 m / s");
    expect(text(calc(["trigonometry"])("sin(30 deg)"))).toBe("0.5");
    expect(text(calc(["logarithms"])("log(1024, 2)"))).toBe("10");
    expect(text(calc(["integers"])("factors(84)"))).toBe("[2, 2, 3, 7]");
    expect(text(calc(["integers"])("gcd(84, 126)"))).toBe("42");
    expect(text(calc(["bases"])("hex(255)"))).toBe("0xff");
  });

  it("gives exact fractions and complex numbers only with their modules", () => {
    expect(text(calc(["arithmetic", "fractions"])("1/3 + 1/6"))).toBe("1/2");
    expect(text(calc(["arithmetic", "fractions"])("sqrt(2)"))).toBe("1.414213562");
    expect(text(calc(["arithmetic"])("sqrt(-4)"))).toBe("ERR notReal");
    expect(text(calc(["arithmetic", "complex"])("sqrt(-4)"))).toBe("2i");
  });

  it("computes statistics, distributions, finance and dates", () => {
    expect(text(calc(["dispersion"])("std(2, 4, 4, 4, 5, 5, 7, 9)"))).toBe("2.138089935");
    expect(text(calc(["distributions"])("normcdf(1.96)"))).toBe("0.9750021049");
    expect(text(calc(["distributions"])("norminv(0.975)"))).toBe("1.959963985");
    expect(text(calc(["distributions"])("binompdf(2, 4, 0.5)"))).toBe("0.375");
    expect(text(calc(["finance"])("pmt(0.01, 12, 1000)"))).toBe("-88.84878868");
    expect(text(calc(["finance", "arithmetic"])("-1000 + npv(0.1, 300, 400, 500)"))).toBe("-21.03681443");
    expect(text(calc(["finance"])("irr(-1000, 600, 600)"))).toBe("0.1306623863");
    expect(text(calc(["dates"])('days("2026-11-01", "2026-11-18")'))).toBe("17");
    expect(text(calc(["dates"])('workdays("2026-11-16", "2026-11-22")'))).toBe("5");
    expect(text(calc(["arithmetic"])('"2026-11-18"'))).toBe('ERR notAllowed "…"');
  });

  it("refuses bad arguments to its own functions with a code, never an English message", () => {
    const err = (r: CalcResult) => (r.ok ? null : r.error);
    expect(err(calc(["dates"])('days("18/11/2026", "2026-11-18")'))).toEqual({ code: "notDate", value: "18/11/2026" });
    expect(err(calc(["distributions"])("norminv(1.5)"))).toEqual({ code: "probability" });
    expect(err(calc(["finance"])("irr(100, 100)"))).toEqual({ code: "noRate" });
    expect(err(calc(["integers"])("factors(1)"))).toEqual({ code: "factors" });
    expect(err(calc(["arithmetic"])("1+".repeat(300) + "1"))).toEqual({ code: "tooLong", max: 500 });
  });
});
