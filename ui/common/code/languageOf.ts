import type { CodeLanguage } from "./CodeEditor";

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

/** The language of a file, by its name. */
export function languageOf(path: string) {
  const name = path.split("/").pop()!;
  return BY_NAME[name] ?? BY_EXTENSION[name.split(".").pop()!.toLowerCase()] ?? "plaintext";
}
