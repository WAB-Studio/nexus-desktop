import { describe, expect, it } from "vitest";
import { parseReview } from "./review";

describe("parseReview", () => {
  it("keeps comments on a line or on an element, and drops those without an anchor", () => {
    const review = parseReview({
      comments: [
        { file: "a.ts", line: 3, severity: "blocking", body: "x" },
        { element: "pay-button", severity: "nope", body: "y" },
        { line: 4, body: "no file" },
        { element: "", body: "empty element" },
      ],
    });
    expect(review).toEqual({
      comments: [
        { file: "a.ts", line: 3, severity: "blocking", body: "x" },
        { element: "pay-button", severity: "suggestion", body: "y" },
      ],
      summary: "",
    });
  });

  it("keeps what it does not know, which is saved back with the rest", () => {
    const saved = { version: 2, comments: [{ file: "a.ts", line: 3, side: "old", severity: "praise", body: "x" }], summary: "s" };
    expect(parseReview(saved)).toEqual(saved);
  });
});
