import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { createElement } from "react";
import { expect, it } from "vitest";
import { rehypeSvg } from "./svg";

const html = (md: string) => renderToStaticMarkup(createElement(ReactMarkdown, { rehypePlugins: [rehypeSvg] }, md));

it("draws an inline svg without what could run or load anything", () => {
  const out = html(
    [
      '<svg viewBox="0 0 10 10" onload="alert(1)" class="button" style="background:url(http://x)">',
      '<script>alert(2)</script><foreignObject><img src="http://x"></foreignObject>',
      '<a href="javascript:alert(3)"><circle cx="5" cy="5" r="4" onclick="alert(4)"/></a>',
      '<path d="M0 0L10 10" stroke-width="2"/><text x="1" y="9">A</text>',
      "</svg>",
    ].join("\n"),
  );
  expect(out).toContain('<svg viewBox="0 0 10 10">');
  expect(out).toContain('<path d="M0 0L10 10" stroke-width="2"></path><text x="1" y="9">A</text>');
  expect(out).not.toMatch(/alert|script|foreignObject|img|href|style|class|circle/i);
});

it("draws one written on a line of a paragraph, and leaves other raw HTML as text", () => {
  expect(html('See <svg viewBox="0 0 4 4"><rect width="4" height="4"/></svg> here.')).toBe('<p>See <svg viewBox="0 0 4 4"><rect width="4" height="4"></rect></svg> here.</p>');
  expect(html("<b>bold</b>")).toBe("<p>&lt;b&gt;bold&lt;/b&gt;</p>");
});
