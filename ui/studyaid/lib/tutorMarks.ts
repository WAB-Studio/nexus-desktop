// Older transcripts hold marks the tutor no longer writes: `[[read-done]]`, `[[phase:…]]` and `[[criteria:…]]` on lines
// of their own are never shown, and a line it once said in a conversation (`[[say]] Hello.`) shows as a quote.

/** A mark of an older transcript, on a line of its own. */
const OLD_MARK = /^\s*\[\[(read-done|phase:[a-z-]+|criteria:[^\]]*)\]\]\s*$/;

/** A line once said in a conversation (`[[say]] Hello.`): its words. */
const SAY = /^\s*\[\[say\]\]\s*(.*\S)\s*$/;

/** The text without its marks; while streaming, a last line opened with `[[` waits until it closes. */
export function stripMarks(text: string): string {
  const lines = text
    .split("\n")
    .filter((line) => !OLD_MARK.test(line))
    .map((line) => line.replace(SAY, "> $1"));
  const last = lines.at(-1);
  if (last !== undefined && last.trimStart().startsWith("[[") && !last.includes("]]")) lines.pop();
  return lines.join("\n");
}
