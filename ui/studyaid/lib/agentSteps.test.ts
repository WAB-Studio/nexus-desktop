import { describe, expect, it } from "vitest";
import { addActivity, closeSteps, duration } from "./agentSteps";

describe("agent steps", () => {
  it("starts a step for each new number and updates the current one with the same number", () => {
    let s = addActivity([], { text: "Thinking…", step: 1 }, 0);
    s = addActivity(s, { text: "Searching the web…", step: 2 }, 5000);
    s = addActivity(s, { text: "Searching the web: “NestJS guards”", step: 2 }, 6000);
    expect(s).toEqual([
      { id: 1, step: 1, text: "Thinking…", startedAt: 0, endedAt: 5000 },
      { id: 2, step: 2, text: "Searching the web: “NestJS guards”", startedAt: 5000 },
    ]);
  });

  it("keeps the ids unique when a second run of the agent in the same turn counts its steps from 1 again", () => {
    let s = addActivity([], { text: "Thinking…", step: 1 }, 0);
    s = addActivity(s, { text: "Reading a file…", step: 2 }, 1000);
    s = addActivity(s, { text: "Checking the reply…" }, 2000);
    s = addActivity(s, { text: "Rewriting the reply…" }, 3000);
    // The rewrite's own steps: 1 and 2 again.
    s = addActivity(s, { text: "Thinking…", step: 1 }, 4000);
    s = addActivity(s, { text: "Reading a file…", step: 2 }, 5000);
    s = addActivity(s, { text: "Reading a file: README.md", step: 2 }, 5500);
    expect(s.map((x) => x.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(s.at(-1)).toMatchObject({ text: "Reading a file: README.md", startedAt: 5000 });
  });

  it("joins thinking blocks that follow each other", () => {
    let s = addActivity([], { text: "Thinking…", step: 1 }, 0);
    s = addActivity(s, { text: "Thinking…", step: 2 }, 3000);
    expect(s).toHaveLength(1);
  });

  it("without step numbers (an older server), a new label is a new step and the same label an update", () => {
    let s = addActivity([], { text: "Writing the curriculum proposal…" }, 0);
    s = addActivity(s, { text: "Writing the curriculum proposal… (2k characters)" }, 1000);
    s = addActivity(s, { text: "Searching the web…" }, 2000);
    expect(s.map((x) => x.text)).toEqual(["Writing the curriculum proposal… (2k characters)", "Searching the web…"]);
  });

  it("closes the current step once, and formats durations", () => {
    const s = closeSteps(addActivity([], { text: "Thinking…", step: 1 }, 0), 65_000);
    expect(s[0]!.endedAt).toBe(65_000);
    expect(closeSteps(s, 99_000)).toBe(s);
    expect(duration(65_000)).toBe("1:05");
    expect(duration(400)).toBe("");
  });
});
