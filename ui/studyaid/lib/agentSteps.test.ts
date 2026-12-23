// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { addActivity, closeSteps, duration } from "./agentSteps";

describe("agent steps", () => {
  it("starts a step for each new number and updates the current one with the same number", () => {
    let s = addActivity([], { tool: null, step: 1 }, 0);
    s = addActivity(s, { tool: "WebSearch", step: 2 }, 5000);
    s = addActivity(s, { tool: "WebSearch", step: 2, detail: "“NestJS guards”" }, 6000);
    expect(s).toEqual([
      { id: 1, step: 1, tool: null, startedAt: 0, endedAt: 5000 },
      { id: 2, step: 2, tool: "WebSearch", detail: "“NestJS guards”", startedAt: 5000 },
    ]);
  });

  it("keeps the ids unique when a second run of the agent in the same turn counts its steps from 1 again", () => {
    let s = addActivity([], { tool: null, step: 1 }, 0);
    s = addActivity(s, { tool: "Read", step: 2 }, 1000);
    s = addActivity(s, { tool: "reply" }, 2000);
    // The rewrite's own steps: 1 and 2 again.
    s = addActivity(s, { tool: null, step: 1 }, 4000);
    s = addActivity(s, { tool: "Read", step: 2 }, 5000);
    s = addActivity(s, { tool: "Read", step: 2, detail: "README.md" }, 5500);
    expect(s.map((x) => x.id)).toEqual([1, 2, 3, 4, 5]);
    expect(s.at(-1)).toMatchObject({ detail: "README.md", startedAt: 5000 });
  });

  it("joins thinking blocks that follow each other", () => {
    let s = addActivity([], { tool: null, step: 1 }, 0);
    s = addActivity(s, { tool: null, step: 2 }, 3000);
    expect(s).toHaveLength(1);
  });

  it("closes the current step once, and formats durations", () => {
    const s = closeSteps(addActivity([], { tool: null, step: 1 }, 0), 65_000);
    expect(s[0]!.endedAt).toBe(65_000);
    expect(closeSteps(s, 99_000)).toBe(s);
    expect(duration(65_000)).toBe("1:05");
    expect(duration(400)).toBe("");
  });
});
