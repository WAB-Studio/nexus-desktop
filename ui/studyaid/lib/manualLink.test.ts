import { describe, expect, it } from "vitest";
import { manualLink } from "./manualLink";

describe("manualLink", () => {
  it("adds the exercise to a manual link, before its anchor", () => {
    expect(manualLink("/manual/ruso/1#ruso-letras/b2", "ex-1")).toBe("/manual/ruso/1?exercise=ex-1#ruso-letras/b2");
    expect(manualLink("/manual/ruso/1", "ex-1")).toBe("/manual/ruso/1?exercise=ex-1");
  });
  it("leaves other links, and links with no exercise, as they are", () => {
    expect(manualLink("https://example.com/manual/x", "ex-1")).toBe("https://example.com/manual/x");
    expect(manualLink("#part-a", "ex-1")).toBe("#part-a");
    expect(manualLink("/manual/ruso/1#t", null)).toBe("/manual/ruso/1#t");
  });
});
