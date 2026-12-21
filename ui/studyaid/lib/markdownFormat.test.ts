import { describe, expect, it } from "vitest";
import { applyFormat, insertSuggestion } from "./markdownFormat";

const sel = (r: { text: string; start: number; end: number }) => r.text.slice(r.start, r.end);

describe("applyFormat", () => {
  it("wraps the selection and keeps it selected", () => {
    const r = applyFormat("use fetch here", 4, 9, "bold");
    expect(r.text).toBe("use **fetch** here");
    expect(sel(r)).toBe("fetch");
  });

  it("writes inline code for one line and a fenced block for several", () => {
    expect(applyFormat("call x now", 5, 6, "code").text).toBe("call `x` now");
    const r = applyFormat("see:\na = 1\nb = 2", 5, 16, "code");
    expect(r.text).toBe("see:\n```\na = 1\nb = 2\n```");
    expect(sel(r)).toBe("a = 1\nb = 2");
  });

  it("prefixes every selected line, numbering a numbered list", () => {
    expect(applyFormat("one\ntwo", 1, 5, "numbers").text).toBe("1. one\n2. two");
    expect(applyFormat("intro\nitem", 8, 8, "tasks").text).toBe("intro\n- [ ] item");
  });

  it("selects the url of a new link, or puts the cursor in empty brackets", () => {
    const r = applyFormat("the docs", 4, 8, "link");
    expect(r.text).toBe("the [docs](url)");
    expect(sel(r)).toBe("url");
    expect(applyFormat("", 0, 0, "link")).toEqual({ text: "[](url)", start: 1, end: 1 });
  });
});

describe("insertSuggestion", () => {
  it("puts the line's code in a suggestion block on its own lines, selected to edit", () => {
    const r = insertSuggestion("Use fetch:", 10, 10, "@active = data[:active] || true");
    expect(r.text).toBe("Use fetch:\n```suggestion\n@active = data[:active] || true\n```");
    expect(sel(r)).toBe("@active = data[:active] || true");
  });
});
