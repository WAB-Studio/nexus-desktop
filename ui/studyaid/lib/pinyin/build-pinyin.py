"""Builds the pinyin input method's candidates (pinyin.json) from the Unihan
database: kHanyuPinlu gives each reading with its frequency, kSimplifiedVariant which characters are traditional.

    curl -sSLO https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip && unzip Unihan.zip Unihan_Readings.txt Unihan_Variants.txt
    python3 build-pinyin.py Unihan_Readings.txt Unihan_Variants.txt pinyin.json

With CC-CEDICT too (https://www.mdbg.net/chinese/dictionary?page=cc-cedict, CC BY-SA 4.0), it also writes the words of
two to four characters, simplified, into pinyin-words.json (under the same licence):

    python3 build-pinyin.py Unihan_Readings.txt Unihan_Variants.txt pinyin.json cedict_1_0_ts_utf-8_mdbg.txt pinyin-words.json

CC-CEDICT has no frequencies: among the words of one pinyin, a word ranks by the geometric mean of its characters'
Unihan frequencies (1 for a character the list lacks). Names of people (surnames), variants and words of more than
MAX_LENGTH characters are left out, so the list stays small.

Each key is a syllable without tone and with its tone number (5 for the neutral one; ü is v): "ni", "ni3", "lv4".
"""
import json, re, sys, unicodedata

src, variants, out = sys.argv[1], sys.argv[2], sys.argv[3]
cedict, words_out = (sys.argv[4], sys.argv[5]) if len(sys.argv) > 5 else (None, None)
MAX_LENGTH = 3
# A character whose simplified variant is another one is traditional: the list is of simplified characters.
traditional = set()
for line in open(variants, encoding="utf-8"):
    if "\tkSimplifiedVariant\t" in line:
        code, _, value = line.rstrip("\n").split("\t")
        char = chr(int(code[2:], 16))
        if any(chr(int(v[2:], 16)) != char for v in value.split()):
            traditional.add(char)
TONES = {"̄": "1", "́": "2", "̌": "3", "̀": "4"}
by_key = {}
for line in open(src, encoding="utf-8"):
    if "\tkHanyuPinlu\t" not in line:
        continue
    code, _, value = line.rstrip("\n").split("\t")
    char = chr(int(code[2:], 16))
    if char in traditional:
        continue
    for m in re.finditer(r"([^\s(]+)\((\d+)\)", value):
        reading, freq = m.group(1), int(m.group(2))
        d = unicodedata.normalize("NFD", reading)
        tone = "5"
        base = ""
        for ch in d:
            if ch in TONES:
                tone = TONES[ch]
            elif ch == "̈":
                base = base[:-1] + "v"  # ü
            else:
                base += ch
        base = base.lower()
        if not re.fullmatch(r"[a-z]+", base):
            raise SystemExit(f"bad reading {reading!r} of {char}")
        for key in (base, base + tone):
            by_key.setdefault(key, {})
            by_key[key][char] = max(by_key[key].get(char, 0), freq)

data = {k: "".join(c for c, _ in sorted(v.items(), key=lambda kv: -kv[1])) for k, v in sorted(by_key.items())}
notice = (
    "Simplified characters by pinyin, most frequent first, from the Unihan database (kHanyuPinlu, kSimplifiedVariant), Unicode, Inc. "
    "Unicode License V3: see LICENSE-UNICODE.txt next to this file."
)
with open(out, "w", encoding="utf-8") as f:
    json.dump({"notice": notice, "syllables": data}, f, ensure_ascii=False, separators=(",", ":"))
    f.write("\n")
print(len(data), "keys")

if cedict:
    freq = {}
    for v in by_key.values():
        for c, f in v.items():
            freq[c] = max(freq.get(c, 0), f)
    seen, scored = set(), []
    for line in open(cedict, encoding="utf-8"):
        m = re.match(r"^\S+ (\S+) \[([^\]]+)\] /(.*)/$", line.rstrip("\n"))
        if not m:
            continue
        word, reading, glosses = m.groups()
        syllables = reading.lower().replace("u:", "v").split()
        if not 2 <= len(word) <= MAX_LENGTH or len(syllables) != len(word) or not all(re.fullmatch(r"[a-z]+[1-5]", x) for x in syllables):
            continue
        if (word, reading) in seen or re.match(r"(old |archaic )?variant of|surname ", glosses):
            continue
        seen.add((word, reading))
        score = 1.0
        for c in word:
            score *= freq.get(c, 1)
        scored.append((score ** (1 / len(word)), word, syllables))
    scored.sort(key=lambda x: -x[0])
    words = {}
    for _, word, syllables in scored:
        for key in ("".join(x[:-1] for x in syllables),):
            words.setdefault(key, [])
            if word not in words[key]:
                words[key].append(word)
    with open(words_out, "w", encoding="utf-8") as f:
        json.dump(
            {
                "notice": "Simplified words by pinyin from CC-CEDICT (https://www.mdbg.net/chinese/dictionary?page=cc-cedict), "
                "Creative Commons Attribution-ShareAlike 4.0 International: this file is under the same licence, see NOTICE-CEDICT.txt next to it.",
                "words": {k: " ".join(v) for k, v in sorted(words.items())},
            },
            f,
            ensure_ascii=False,
            separators=(",", ":"),
        )
        f.write("\n")
    print(len(scored), "words,", len(words), "keys")
