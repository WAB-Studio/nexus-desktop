import { createInstance } from "i18next";
import { describe, expect, it } from "vitest";
import type { CourseView } from "studyaid-client/api";
import { courseLine, practicedLine } from "./courseLine";
import { CATALOGS } from "studyaid-client/catalogs";

const i18n = createInstance();
void i18n.init({ resources: CATALOGS, lng: "es", ns: ["home"], defaultNS: "home", initAsync: false, interpolation: { escapeValue: false } });

const view = (placed: number, inPractice = 0): CourseView => ({ track: "ux", name: "UX/UI", inFocus: true, pinned: false, level: 1, completed: false, waiting: null, progress: 0.1, done: placed, placed, total: 5, practiced: [], inPractice });
const line = (lng: string, placed: number, inPractice = 0) => courseLine(i18n.getFixedT(lng, "home") as never, view(placed, inPractice), "10%");

describe("a course's line with topics placed by the diagnostic", () => {
  it("takes the placed part's plural from the placed count, not from the course's topics", () => {
    expect(line("es", 1).text).toBe("0/5 temas · 1 ubicado");
    expect(line("es", 2).text).toBe("0/5 temas · 2 ubicados");
    expect(line("fr", 1).text).toBe("0/5 thèmes · 1 placé");
    expect(line("it", 1).text).toBe("0/5 argomenti · 1 collocato");
    expect(line("es", 1).bar).toBe("UX/UI: curso 1 10% dominado, 0 de 5 temas practicados, 1 ubicado por el diagnóstico y aún sin practicar");
    expect(line("es", 2).bar).toBe("UX/UI: curso 1 10% dominado, 0 de 5 temas practicados, 2 ubicados por el diagnóstico y aún sin practicar");
    expect(line("en", 1).bar).toBe("UX/UI: course 1 10% mastered, 0 of 5 topics practiced, 1 placed by the diagnostic and not practiced yet");
  });

  it("without placed topics, the plain line", () => {
    expect(line("es", 0)).toEqual({ text: "0/5 temas", bar: "UX/UI: curso 1 10% dominado, 0 de 5 temas completados" });
  });
});

describe("a course with topics in practice", () => {
  it("says the percentage is mastery and counts the topics worked on apart, before the placed ones", () => {
    expect(line("es", 0, 2)).toEqual({ text: "0/5 temas · 2 en práctica", bar: "UX/UI: curso 1 10% dominado, 0 de 5 temas completados, 2 en práctica" });
    expect(line("en", 1, 1).text).toBe("0/5 topics · 1 in practice · 1 placed");
  });
});

describe("a topic practised below its depth", () => {
  it("says how far it got in words, never a percentage", () => {
    const p = { id: "s", name: "Escalado vertical y horizontal", reached: 2, depth: 3 };
    expect(practicedLine(i18n.getFixedT("es", "home") as never, p)).toBe("Escalado vertical y horizontal: practicado hasta profundidad 2 de 3");
    expect(practicedLine(i18n.getFixedT("en", "home") as never, p)).toBe("Escalado vertical y horizontal: practiced up to depth 2 of 3");
  });
});
