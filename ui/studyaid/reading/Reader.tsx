import { useQueryClient } from "@tanstack/react-query";
import { useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Track } from "studyaid-client/api";
import { MAX_CONTEXT_CHARS, type SourceView } from "studyaid-client/reading";
import { Button } from "../../common/Button";
import { useKept } from "../../common/kept";
import { RadioGroup } from "../../common/RadioGroup";
import { TextBox } from "../../common/TextBox";
import { typingProps } from "../keyboard/typing";
import { segment, selectionText, tap, type Selection } from "../lib/segment";
import { VoiceNote } from "../voice/VoiceNote";
import { CoverageTest } from "./CoverageTest";
import { MarkedWords } from "./MarkedWords";
import { ReadingEntry } from "./ReadingEntry";
import { lookUp, type Selected } from "./useLookup";
import { useDraft } from "./useReading";
import { Play } from "./WordEntry";
import { Words } from "./Words";

type Mode = "lookup" | "mark";
const MODES: Mode[] = ["lookup", "mark"];

/** The sentence the student is on and its words to tap: looked up now, or marked to look them up together at the end.
 * For one track and book: another one starts over. */
export function Reader({ track, book, chapter }: { track: Track; book?: SourceView; chapter?: number }) {
  const { t } = useTranslation("home");
  const id = useId();
  const queries = useQueryClient();
  const language = track.targetLanguage!;
  const where = `${track.id}/${book?.id ?? ""}`;
  const [mode, setMode] = useState<Mode>("lookup");
  const [kept, setSentence] = useDraft<string>("sentence", where);
  const sentence = kept ?? "";
  const [selection, setSelection] = useState<Selection | null>(null);
  const [shown, setShown] = useState<Selected | null>(null);
  const [all, setMarked] = useKept<Selected[]>("studyaid.reading.marked");
  const marked = (all ?? []).filter((word) => word.track === track.id && word.sourceId === book?.id);
  const [page] = useDraft("page", where);
  const [testing, setTesting] = useState(page !== null);
  const box = useRef<HTMLTextAreaElement>(null);
  const words = useRef<HTMLParagraphElement>(null);

  const tokens = useMemo(() => segment(sentence, language), [sentence, language]);
  const text = selection && selectionText(sentence, tokens, selection);
  const selected: Selected | null = text
    ? { text, context: sentence.trim(), track: track.id, ...(book && { sourceId: book.id, ...(chapter && { chapter }) }) }
    : null;

  const show = () => {
    setShown(selected);
    void lookUp(queries, selected!);
  };
  const mark = () => {
    const { text, context } = selected!;
    if (!marked.some((word) => word.text === text && word.context === context)) setMarked([...(all ?? []), selected!]);
    setSelection(null);
    // The button goes with the selection.
    words.current!.focus();
  };

  return (
    <section className="reading-reader">
      <div className="reading-modes">
        <RadioGroup
          inline
          label={t("reading.mode.legend")}
          value={mode}
          choices={MODES.map((mode) => ({ value: mode, label: t(`reading.mode.${mode}`) }))}
          onChange={setMode}
        />
        <Button className="button button-small button-ghost" aria-expanded={testing} onClick={() => setTesting(!testing)}>
          {t("reading.test.open")}
        </Button>
      </div>
      {mode === "mark" && <p className="view-message rise">{t("reading.mode.markHint")}</p>}
      {testing && <CoverageTest track={track} book={book} onClose={() => setTesting(false)} />}
      <div className="reading-field">
        <label htmlFor={id}>{t("reading.sentence")}</label>
        <TextBox
          {...typingProps("phonetic", language)}
          ref={box}
          id={id}
          grow
          rows={2}
          maxLength={MAX_CONTEXT_CHARS}
          value={sentence}
          placeholder={t("reading.sentencePlaceholder")}
          onChange={(event) => {
            setSentence(event.target.value);
            setSelection(null);
          }}
        />
      </div>
      {tokens.some(({ word }) => word) && (
        <div className="rise">
          <div className="reading-sentence">
            <Play text={sentence.trim()} language={language} label={t("reading.listen")} />
            <p ref={words} tabIndex={-1} lang={language} className="reading-text">
              <Words
                tokens={tokens}
                isOn={(index) => !!selection && index >= selection.from && index <= selection.to}
                onTap={(index) => setSelection(tap(tokens, selection, index))}
              />
            </p>
          </div>
          <VoiceNote language={language} />
          <p className="word-quiet">{t("reading.tapHint")}</p>
        </div>
      )}
      {selected && (
        <Button className="button button-small button-primary reading-act rise" onClick={mode === "lookup" ? show : mark}>
          {t(mode === "lookup" ? "reading.lookUp" : "reading.mark", { text })}
        </Button>
      )}
      {shown && mode === "lookup" && (
        <div className="panel rise">
          <ReadingEntry key={`${shown.text}\n${shown.context}`} selected={shown} />
        </div>
      )}
      {marked.length > 0 && (
        <MarkedWords
          language={language}
          marked={marked}
          onClear={() => {
            setMarked((all ?? []).filter((word) => !marked.includes(word)));
            box.current!.focus();
          }}
        />
      )}
    </section>
  );
}
