import type { Language } from "studyaid-client/exercise";
import type { CodeLanguage } from "../../common/code/CodeEditor";

/** What the code editor calls each language an exercise is written in. */
export const EDITOR_LANGUAGE: Record<Language, CodeLanguage> = {
  python: "python",
  node: "typescript",
  java: "java",
  cpp: "cpp",
  ruby: "ruby",
};
