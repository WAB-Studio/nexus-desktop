import { expect, test } from "vitest";
import { Echo } from "./echo";

test("a text typed and given back late never replaces what was typed after it, and one from outside does", () => {
  const echo = new Echo("a");
  echo.tell("ab");
  echo.tell("abc");
  expect(echo.isNews("ab", "abc")).toBe(false);
  expect(echo.isNews("abc", "abc")).toBe(false);
  // Everything came back: now even a text it once had is another's.
  expect(echo.isNews("ab", "abc")).toBe(true);
  echo.tell("abcd");
  expect(echo.isNews("ab", "abcd")).toBe(false);
  expect(echo.isNews("other", "abcd")).toBe(true);
});

test("a text with a version replaces the editor's when that changes, also by one typed a moment ago", () => {
  const echo = new Echo("a", "v1");
  echo.tell("ab");
  echo.tell("abc");
  expect(echo.isNews("ab", "abc", "v1")).toBe(false);
  expect(echo.isNews("ab", "abc", "v2")).toBe(true);
  expect(echo.isNews("ab", "abcd", "v2")).toBe(false);
});
