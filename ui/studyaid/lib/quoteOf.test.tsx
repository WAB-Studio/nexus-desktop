// @vitest-environment jsdom
// A quoted selection with formulas: the browser's own text of one holds all KaTeX draws («v B v B» for `$v_B$`).
import { act, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";
import { StudentText } from "../chat/Quotes";
import { MathContext, StudyMarkdown } from "../common/StudyMarkdown";
import { quoteOf } from "./quoteOf";
import { composeMessage } from "./tutorQuotes";

/** Drawn, once KaTeX arrived. */
async function drawn(node: ReactNode, formulas: number) {
  const { container } = await act(async () =>
    render(
      <MemoryRouter>
        <MathContext value>{node}</MathContext>
      </MemoryRouter>,
    ),
  );
  await waitFor(() => expect(container.querySelectorAll(".katex")).toHaveLength(formulas));
  return container;
}

const statement = (text: string, formulas: number) =>
  drawn(
    <div data-quote-label="Context">
      <StudyMarkdown text={text} />
    </div>,
    formulas,
  );

test("a formula is quoted as it was written, and the chat draws it", async () => {
  const text = "A source of value $v_B$. It costs \\$5.\n\n$$\nv = R i\n$$";
  const page = await statement(text, 2);
  const range = document.createRange();
  range.selectNodeContents(page.firstElementChild!);
  const quote = quoteOf(range, "as the browser reads it")!;
  expect(quote.text).toBe(text);
  const sent = await drawn(<StudentText text={composeMessage([quote], "Why?")} />, 2);
  expect(sent.querySelector("blockquote p")!.lastChild!.textContent).toBe(". It costs $5.");
});

test("a piece of a formula takes it whole", async () => {
  const letter = (await statement("The value $v_B$ rises.", 1)).querySelector(".katex-html .mord")!;
  const range = document.createRange();
  range.setStart(letter, 0);
  range.setEnd(letter.closest("p")!.lastChild!, 6);
  expect(quoteOf(range, "B rises")!.text).toBe("$v_B$ rises");
  range.selectNodeContents(letter);
  expect(quoteOf(range, "vB")!.text).toBe("$v_B$");
});
