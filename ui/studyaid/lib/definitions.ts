// Where a name is defined in an exercise's files, for Ctrl+click (go to definition) in the editor.
// Monaco has language services only for TypeScript/JavaScript; the runners' other languages get this
// line-based search: good enough for the small projects of an exercise, without parsing them.

export interface SourceFile {
  path: string;
  text: string;
}

export interface Definition {
  path: string;
  /** 1-based, as Monaco counts. */
  line: number;
  column: number;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Keywords that start a statement that may look like a C-family declaration but is not one. */
const NOT_A_TYPE = /^\s*(return|new|if|else|while|for|switch|case|throw|delete|do|goto|sizeof|typeof)\b/;

/** Each language's declaration lines for `name`, which is their first capture group (flag `d`: its column). */
function patterns(language: string, name: string): RegExp[] {
  const n = escape(name);
  switch (language) {
    case "python":
      return [new RegExp(`^\\s*(?:async\\s+)?def\\s+(${n})\\b`, "d"), new RegExp(`^\\s*class\\s+(${n})\\b`, "d"), new RegExp(`^(${n})\\s*(?::[^=]*)?=(?!=)`, "d")];
    case "ruby":
      return [new RegExp(`^\\s*def\\s+(?:self\\.)?(${n})\\b`, "d"), new RegExp(`^\\s*(?:class|module)\\s+(${n})\\b`, "d")];
    case "java":
      return [
        new RegExp(`\\b(?:class|interface|enum|record)\\s+(${n})\\b`, "d"),
        // A method or constructor declaration: a type (or modifiers) before the name, and no `;` (a call or a prototype).
        new RegExp(`^\\s*(?:[\\w<>\\[\\],.?@]+\\s+)+(${n})\\s*\\([^;]*$`, "d"),
      ];
    case "cpp":
      return [
        new RegExp(`\\b(?:class|struct|enum|union|namespace)\\s+(${n})\\b`, "d"),
        new RegExp(`^\\s*#\\s*define\\s+(${n})\\b`, "d"),
        new RegExp(`^\\s*(?:[\\w:<>,]+[\\s*&]+)+(?:\\w+::)*(${n})\\s*\\([^;]*$`, "d"),
      ];
    default:
      return [];
  }
}

/** The languages this search covers (Monaco's own services cover TypeScript and JavaScript). */
export const DEFINITION_LANGUAGES = ["python", "ruby", "java", "cpp"] as const;

/**
 * Every declaration of `name` in `files` written in `language`, the current file's first: a
 * function, method, class or (Python) top-level assignment. Comments and strings are not told
 * apart: a commented-out `def name` also counts, which is harmless for a jump.
 */
export function findDefinitions(files: SourceFile[], name: string, language: string, current?: string): Definition[] {
  if (!/^\w+$/.test(name)) return [];
  const found: Definition[] = [];
  const ordered = [...files].sort((a, b) => Number(b.path === current) - Number(a.path === current));
  const res = patterns(language, name);
  for (const file of ordered) {
    file.text.split("\n").forEach((line, i) => {
      if (language !== "python" && language !== "ruby" && NOT_A_TYPE.test(line)) return;
      for (const re of res) {
        const start = re.exec(line)?.indices?.[1]?.[0];
        if (start === undefined) continue;
        found.push({ path: file.path, line: i + 1, column: start + 1 });
        return;
      }
    });
  }
  return found;
}
