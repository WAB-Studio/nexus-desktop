// The Reading screen cuts what the student pasted into words with Intl.Segmenter in the track's language, in any
// language: Russian, Chinese (no spaces), German and Spanish here. A tap widens a selection of neighbouring words up
// to the lookup's limit, narrows it from an end or starts a new one; a one-page test counts every word of the page
// and every occurrence of a word marked once.

import { describe, expect, it } from "vitest";
import { coverage, segment, selectedWords, selectionText, tap, type Selection } from "./segment";
import { knownShare } from "studyaid-client/reading";

const words = (text: string, language: string) => segment(text, language).filter((t) => t.word).map((t) => t.text);
const index = (tokens: ReturnType<typeof segment>, word: string) => tokens.findIndex((t) => t.text === word);

describe("segment", () => {
  it("cuts Russian, German and Spanish at spaces and punctuation, keeping the letters a word has", () => {
    expect(words("Я видел собаку, и она убежала.", "ru-RU")).toEqual(["Я", "видел", "собаку", "и", "она", "убежала"]);
    expect(words("Er fängt morgen an.", "de-DE")).toEqual(["Er", "fängt", "morgen", "an"]);
    expect(words("¿Me lo das? Dámelo ya.", "es-ES")).toEqual(["Me", "lo", "das", "Dámelo", "ya"]);
  });

  it("cuts Chinese, written without spaces, into words", () => {
    const zh = words("我在银行工作。", "zh-CN");
    expect(zh.join("")).toBe("我在银行工作");
    expect(zh.length).toBeGreaterThan(2);
    expect(zh).toContain("银行");
  });
});

describe("tap", () => {
  const text = "Мы должны сделать вывод из этого.";
  const tokens = segment(text, "ru-RU");
  const at = (w: string) => index(tokens, w);

  it("widens a selection with the next or the previous word, and gives the text as written", () => {
    let s = tap(tokens, null, at("сделать"));
    s = tap(tokens, s, at("вывод"));
    expect(selectionText(text, tokens, s!)).toBe("сделать вывод");
    s = tap(tokens, s, at("должны"));
    expect(selectionText(text, tokens, s!)).toBe("должны сделать вывод");
  });

  it("narrows it from an end, clears its only word, and starts again on a word apart", () => {
    let s: Selection | null = { from: at("должны"), to: at("вывод") };
    s = tap(tokens, s, at("должны"));
    expect(selectionText(text, tokens, s!)).toBe("сделать вывод");
    expect(tap(tokens, { from: at("вывод"), to: at("вывод") }, at("вывод"))).toBeNull();
    expect(tap(tokens, s, at("этого"))).toEqual({ from: at("этого"), to: at("этого") });
    expect(tap(tokens, s, index(tokens, " "))).toBe(s);
  });

  it("stops widening at the lookup's limit of words", () => {
    const long = "one two three four five six seven";
    const t = segment(long, "en-US");
    let s: Selection | null = null;
    for (const w of long.split(" ")) s = tap(t, s, index(t, w));
    expect(selectedWords(t, s!)).toBe(1);
    expect(selectionText(long, t, s!)).toBe("seven");
  });
});

describe("coverage", () => {
  it("counts the page's words and every occurrence of a word marked, whatever its case", () => {
    const tokens = segment("Собака видит собаку. Собака бежит.", "ru-RU");
    const c = coverage(tokens, new Set(["собака"]), "ru-RU");
    expect(c).toEqual({ words: 5, marked: 2, unknown: ["собака"] });
    expect(knownShare(c)).toBe(60);
  });
});
