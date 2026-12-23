import { describe, expect, it } from "vitest";
import { localizeSections, sectionKey, workPanel } from "./markdownSections";

describe("localizeSections", () => {
  it("relabels only the headings the app validates, outside code fences", () => {
    const md = "## Required elements\n- a\n\n## My notes\n```md\n## Typical mistakes\n```";
    expect(localizeSections(md, (key) => `<${key}>`)).toBe("## <requiredElements>\n- a\n\n## My notes\n```md\n## Typical mistakes\n```");
  });

  it("keeps a part's letter, in the current language", () => {
    const md = "## Part a\nx\n\n## Parte b\n\n## Partenza\n\n## Parts";
    expect(localizeSections(md, (key) => `<${key}>`)).toBe("## <part> a\nx\n\n## <part> b\n\n## Partenza\n\n## <parts>");
  });

  it("recognises a heading in any locale", () => {
    expect([sectionKey("The problem"), sectionKey("El problema"), sectionKey(" el CASO real "), sectionKey("Contexto"), sectionKey("Mis notas")]).toEqual(["theProblem", "theProblem", "realWorldCase", "context", undefined]);
  });
});

describe("workPanel", () => {
  it("keeps the context and the problem, in any locale, and leaves the rest in Start here", () => {
    const md = "# Notes\n\n## Contexto\n\n1. Laura met the team on Monday.\n\n## El problema\n\nDecide from her notes.\n\n## Partes\n\na, b\n\n## El caso real\n\nGoogle.";
    expect(workPanel(md)).toEqual({ context: "1. Laura met the team on Monday.", problem: "Decide from her notes." });
  });

  it("shows the problem alone when there is no context, and nothing when there is neither", () => {
    expect(workPanel("## The problem\n\n38 tickets.\n\n## What to deliver\n\nA text.")).toEqual({ context: null, problem: "38 tickets." });
    expect(workPanel("## Context\n\n   \n\n## What to deliver\n\nA text.")).toBeNull();
  });
});
