// The languages the editor colours. Monaco loads a grammar at its first use, showing plain text meanwhile; these are
// there from the start. JSON's comes with its own service.
import * as monaco from "monaco-editor/editor/editor.api";
import * as cpp from "monaco-editor/languages/definitions/cpp/cpp";
import * as java from "monaco-editor/languages/definitions/java/java";
import * as javascript from "monaco-editor/languages/definitions/javascript/javascript";
import * as markdown from "monaco-editor/languages/definitions/markdown/markdown";
import * as python from "monaco-editor/languages/definitions/python/python";
import * as ruby from "monaco-editor/languages/definitions/ruby/ruby";
import * as shell from "monaco-editor/languages/definitions/shell/shell";
import * as typescript from "monaco-editor/languages/definitions/typescript/typescript";
import * as xml from "monaco-editor/languages/definitions/xml/xml";
import * as yaml from "monaco-editor/languages/definitions/yaml/yaml";
import type { CodeLanguage } from "./CodeEditor";

const GRAMMARS = { cpp, java, javascript, markdown, python, ruby, shell, typescript, xml, yaml };

const BY_EXTENSION: Record<string, CodeLanguage> = {
  rb: "ruby",
  rake: "ruby",
  gemspec: "ruby",
  py: "python",
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  c: "cpp",
  cc: "cpp",
  cpp: "cpp",
  cxx: "cpp",
  h: "cpp",
  hpp: "cpp",
  java: "java",
  md: "markdown",
  json: "json",
  sh: "shell",
  bash: "shell",
  yml: "yaml",
  yaml: "yaml",
  xml: "xml",
};

/** CMake has no grammar: shell is the closest (# comments, ${vars}). */
const BY_NAME: Record<string, CodeLanguage> = { "CMakeLists.txt": "shell", Gemfile: "ruby", Rakefile: "ruby" };

export function languageOf(path: string) {
  const name = path.split("/").pop()!;
  return BY_NAME[name] ?? BY_EXTENSION[name.split(".").pop()!.toLowerCase()] ?? "plaintext";
}

for (const [id, { conf, language }] of Object.entries(GRAMMARS)) {
  monaco.languages.register({ id });
  monaco.languages.setMonarchTokensProvider(id, language);
  monaco.languages.setLanguageConfiguration(id, conf);
}
