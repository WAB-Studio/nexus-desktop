import { useQuery } from "@tanstack/react-query";
import { useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { LoadError } from "../../common/LoadError";
import { TextField } from "../../common/TextBox";
import { candidatesFor, type Candidate, type Syllables, type Words } from "../lib/pinyin/pinyin";

// Big: only for who writes Chinese.
async function loadLists(): Promise<{ syllables: Syllables; words: Words }> {
  const [characters, words] = await Promise.all([import("../lib/pinyin/pinyin.json"), import("../lib/pinyin/pinyin-words.json")]);
  return { syllables: characters.default.syllables, words: words.default.words };
}

/** Pinyin written in a box of its own, and the words and characters it may be: the picked one goes to the answer and the
 * rest of the pinyin stays, to go on. */
export function PinyinPicker({ onPick }: { onPick: (text: string, stay?: boolean) => void }) {
  const { t } = useTranslation("exercise");
  const [pinyin, setPinyin] = useState("");
  const { data, error, refetch } = useQuery({ queryKey: ["pinyin"], queryFn: loadLists, staleTime: Infinity });
  const typed = pinyin.trim();
  const candidates = data && typed ? candidatesFor(typed, data.syllables, data.words) : [];

  const pick = ({ text, rest }: Candidate, stay?: boolean) => {
    onPick(text, stay);
    setPinyin(rest);
  };
  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    // The digits are the tones: only the first one has keys.
    if ((event.key === "Enter" || event.key === " ") && candidates[0]) pick(candidates[0], true);
    // With nothing to clear, it is the card's.
    else if (event.key === "Escape" && pinyin) setPinyin("");
    else return;
    event.preventDefault();
  };
  return (
    <div className="keyboard-pinyin">
      <label>
        {t("inputMethod.pinyin")}
        <TextField
          className="mono"
          autoComplete="off"
          placeholder={t("inputMethod.pinyinPlaceholder")}
          value={pinyin}
          onChange={(event) => setPinyin(event.target.value)}
          onKeyDown={keys}
        />
      </label>
      {candidates.length > 0 && (
        <div role="group" aria-label={t("inputMethod.candidates", { pinyin: typed })} className="keyboard-keys">
          {candidates.map((candidate) => (
            <Button key={candidate.text} className="button button-small keyboard-character" lang="zh" onClick={() => pick(candidate)}>
              {candidate.text}
            </Button>
          ))}
        </div>
      )}
      {data && typed && candidates.length === 0 && <p className="keyboard-note">{t("inputMethod.noCandidates", { pinyin: typed })}</p>}
      {error && <LoadError message={error.message} onRetry={refetch} />}
    </div>
  );
}
