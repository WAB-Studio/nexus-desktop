import { describe, expect, it } from "vitest";
import { stripMarks } from "./tutorMarks";

describe("tutor marks", () => {
  it("strips the marks of older transcripts, and the marks never show", () => {
    expect(stripMarks("Right.\n[[read-done]]\nNext step.\n[[phase:deep-dive]]")).toBe("Right.\nNext step.");
    // Streaming: an unfinished mark stays hidden; a closed non-mark shows.
    expect(stripMarks("Right.\n[[phase:mo")).toBe("Right.");
    expect(stripMarks("Better.\n[[criteria:b:missing:who has the problem]]\n[[criteria:c:met]]")).toBe("Better.");
    expect(stripMarks("Inline [[read-done]] stays.")).toBe("Inline [[read-done]] stays.");
    expect(stripMarks("[[not a mark]]")).toBe("[[not a mark]]");
  });
});
