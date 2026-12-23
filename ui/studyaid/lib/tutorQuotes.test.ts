import { describe, expect, it } from "vitest";
import { composeMessage, parseMessage } from "./tutorQuotes";

describe("composeMessage", () => {
  it("puts each quote before the question: prose as a sourced blockquote, code as a fenced block with file:lines", () => {
    const message = composeMessage(
      [
        { text: "The gateway retries.\n\nThen it gives up.", source: "Explanation · Why this design" },
        { text: "def call\n  retry\nend\n", source: "gateway.rb:12-14", language: "ruby" },
      ],
      "  Why not retry forever?  ",
    );
    expect(message).toBe(
      [
        "> **Explanation · Why this design**",
        ">",
        "> The gateway retries.",
        ">",
        "> Then it gives up.",
        "",
        "`gateway.rb:12-14`",
        "```ruby",
        "def call",
        "  retry",
        "end",
        "```",
        "",
        "Why not retry forever?",
      ].join("\n"),
    );
    expect(composeMessage([], "Just text")).toBe("Just text");
  });
});

describe("parseMessage", () => {
  const quotes = [
    { text: "The gateway retries.\n\nThen it gives up.", source: "Explanation · Why this design" },
    { text: "def call\n  retry\nend", source: "gateway.rb:12-14", language: "ruby" },
  ];

  it("takes composeMessage's quotes back out, with what the student wrote after them", () => {
    expect(parseMessage(composeMessage(quotes, "Why not retry forever?"))).toEqual({ quotes, text: "Why not retry forever?" });
    expect(parseMessage(composeMessage(quotes, ""))).toEqual({ quotes, text: "" });
    expect(parseMessage(composeMessage([{ text: "x = 1\n\ny = 2", source: "a.py:1-3", language: "python" }], "Why?"))).toEqual({
      quotes: [{ text: "x = 1\n\ny = 2", source: "a.py:1-3", language: "python" }],
      text: "Why?",
    });
  });

  it("leaves a message that does not start with a quote as written", () => {
    for (const text of ["Just text", "> my own quote\n\nand text", "> **Source**\n> no blank line after the source", "> **S**\n>\n> a\nright after"]) {
      expect(parseMessage(text)).toEqual({ quotes: [], text });
    }
  });
});
