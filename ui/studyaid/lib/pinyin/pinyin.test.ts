import { describe, expect, it } from "vitest";
import { candidatesFor, candidatesOf, firstSyllable, normalizePinyin } from "./pinyin";
import wordData from "./pinyin-words.json";
import data from "./pinyin.json";

describe("pinyin", () => {
  const syllables = data.syllables as Record<string, string>;

  it("reads the first syllable with or without its tone, and leaves the rest", () => {
    expect(firstSyllable("ni3hao", syllables)).toEqual({ syllable: "ni3", rest: "hao" });
    expect(firstSyllable("nihao", syllables)).toEqual({ syllable: "ni", rest: "hao" });
    expect(firstSyllable("xi'an", syllables)).toEqual({ syllable: "xi", rest: "an" });
    expect(firstSyllable("123", syllables)).toBeNull();
    expect(normalizePinyin("Lü4")).toBe("lv4");
  });

  it("offers the words of the longest beginning first, then the characters of the first syllable", () => {
    const words = wordData.words as Record<string, string>;
    const of = (input: string) => candidatesFor(input, syllables, words);
    expect(of("nihao")[0]).toEqual({ text: "你好", rest: "" });
    expect(of("ni3hao3")[0]!.text).toBe("你好");
    expect(of("xiexie")[0]!.text).toBe("谢谢");
    expect(of("zhongguoren")[0]!.text).toBe("中国人");
    // The word takes its pinyin and leaves the rest; the characters of «ni» come after the words.
    expect(of("nihaoma")[0]).toEqual({ text: "你好", rest: "ma" });
    expect(of("nihao").map((c) => c.text)).toContain("你");
    expect(of("nihao").find((c) => c.text === "你")!.rest).toBe("hao");
    expect(of("ni3").map((c) => c.text)[0]).toBe("你");
  });

  it("offers the most frequent simplified characters first", () => {
    expect(candidatesOf("ni3", syllables)[0]).toBe("你");
    expect(candidatesOf("zhong1", syllables)).toContain("中");
    expect(candidatesOf("xie4", syllables)).toContain("谢");
    expect(candidatesOf("xie4", syllables)).not.toContain("謝");
  });
});
