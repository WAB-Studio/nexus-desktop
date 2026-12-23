// Text the student picked elsewhere on the screen to ask the tutor about.

export interface Quote {
  text: string;
  /** Where it came from: "Explanation · Why this design", "gateway.rb:12-18"… */
  source: string;
  /** Set for code from the editor: the quote goes as a fenced block. */
  language?: string;
}

/** A fence longer than any run of backticks in `code`. */
export const fence = (code: string) => {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((m) => m.length));
  return "`".repeat(longest + 1);
};

function quoteToMarkdown(q: Quote): string {
  const text = q.text.replace(/\s+$/, "");
  if (q.language !== undefined) {
    const f = fence(text);
    return `\`${q.source}\`\n${f}${q.language}\n${text}\n${f}`;
  }
  const lines = text.split("\n").map((l) => (l ? `> ${l}` : ">"));
  return [`> **${q.source}**`, ">", ...lines].join("\n");
}

/** The chat message: each quote with its source, then what the student wrote. */
export function composeMessage(quotes: readonly Quote[], text: string): string {
  return [...quotes.map(quoteToMarkdown), text.trim()].filter(Boolean).join("\n\n");
}

/** The first few words, for a chip. */
export function quotePreview(text: string, words = 6): string {
  const all = text.trim().split(/\s+/);
  return all.slice(0, words).join(" ") + (all.length > words ? "…" : "");
}

/**
 * A sent message taken apart again (composeMessage's format): the quotes it starts with, and what the student wrote.
 * The chat shows each quote in a box of its own instead of the Markdown that carried it. A message that does not
 * start that way comes back whole as its text.
 */
export function parseMessage(message: string): { quotes: Quote[]; text: string } {
  const lines = message.split("\n");
  const quotes: Quote[] = [];
  let i = 0;
  while (i < lines.length) {
    const prose = lines[i]!.match(/^> \*\*(.+)\*\*$/);
    const code = lines[i]!.match(/^`([^`]+)`$/);
    const open = code && lines[i + 1]?.match(/^(`{3,})(\S*)$/);
    let end: number;
    if (prose && lines[i + 1] === ">") {
      end = i + 2;
      while (end < lines.length && lines[end]!.startsWith(">")) end++;
      quotes.push({ text: lines.slice(i + 2, end).map((l) => l.replace(/^> ?/, "")).join("\n"), source: prose[1]! });
    } else if (code && open) {
      const close = lines.indexOf(open[1]!, i + 2);
      if (close < 0) break;
      quotes.push({ text: lines.slice(i + 2, close).join("\n"), source: code[1]!, language: open[2]! });
      end = close + 1;
    } else break;
    // composeMessage puts a blank line after each quote.
    if (end < lines.length && lines[end] !== "") return { quotes: [], text: message };
    i = end + 1;
  }
  return { quotes, text: lines.slice(i).join("\n") };
}
