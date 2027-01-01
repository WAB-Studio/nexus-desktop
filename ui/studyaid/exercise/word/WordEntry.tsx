// A word looked up, as its dictionary entry, and saving it as a card.
import bookmarkIcon from "@fluentui/svg-icons/icons/bookmark_20_regular.svg?raw";
import bookmarkAddIcon from "@fluentui/svg-icons/icons/bookmark_add_20_regular.svg?raw";
import speakerIcon from "@fluentui/svg-icons/icons/speaker_2_20_regular.svg?raw";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { RecordingCredit } from "studyaid-client/bank";
import { markedReading, shownWord, type LookupResult, type WordLookup } from "studyaid-client/lookup";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { LoadError } from "../../../common/LoadError";
import { ActionError } from "../../common/ActionError";
import { Credit } from "../../common/Credit";
import { api, keys } from "../../data/client";
import { languageName } from "../../keyboard/typing";
import { sayWord, stopSound } from "../../voice/sound";
import "./entry.css";

/** Says a word or a sentence. */
const Play = ({ text, language, label, onCredit }: { text: string; language: string; label: string; onCredit?: (credit: RecordingCredit | null) => void }) => (
  <Button
    className="button button-small button-icon button-ghost"
    aria-label={label}
    title={label}
    onClick={() => void sayWord(text, language, onCredit)}
  >
    <Icon svg={speakerIcon} />
  </Button>
);

export function WordEntry(props: {
  /** What was looked up. */
  text: string;
  /** `undefined` while it is looked up. */
  result: LookupResult | undefined;
  error: Error | null;
  onRetry: () => Promise<unknown>;
  save: ReactNode;
  /** Between the meaning and the examples. */
  children?: ReactNode;
}) {
  const { result, error } = props;
  const { t } = useTranslation("exercise");
  /** Of who says the word, once heard. */
  const [credit, setCredit] = useState<RecordingCredit | null>(null);
  useEffect(() => stopSound, []);
  if (error) return <LoadError message={error.message} onRetry={props.onRetry} />;
  if (!result)
    return (
      <p role="status" className="word-quiet">
        {t("word.looking", { word: props.text })}
      </p>
    );
  if ("foreign" in result) {
    const { text: word, language, wordLanguage } = result.foreign;
    return (
      <p role="status" className="word-quiet rise">
        {wordLanguage
          ? t("word.otherLanguage", { word, language: languageName(language), wordLanguage: languageName(wordLanguage) })
          : t("word.notInLanguage", { word, language: languageName(language) })}
      </p>
    );
  }
  const { word, form } = result;
  return (
    <div className="word rise">
      <div>
        <div className="word-head">
          <h2 lang={word.language}>{shownWord(word)}</h2>
          <Play text={word.text} language={word.language} label={t("word.play", { word: word.text })} onCredit={setCredit} />
        </div>
        <Credit credit={credit} />
        <Pronunciation key={word.text} word={word} />
        {form && (
          <p className="word-quiet">
            {form.label ? t("word.formLabel", { form: form.text, label: form.label }) : t("word.form", { form: form.text })}
          </p>
        )}
        {word.grammar && <p className="word-quiet">{word.grammar}</p>}
      </div>
      {props.save}
      {word.translation && (
        <p>
          <span className="word-quiet">{t("word.translation")}</span> {word.translation}
        </p>
      )}
      {/* First in the student's language: a new word's meaning comes in one they master. */}
      <div>
        {word.meaningTranslation && <p>{word.meaningTranslation}</p>}
        <p className={word.meaningTranslation && "word-quiet"} lang={word.language}>
          {word.meaning}
        </p>
      </div>
      {props.children}
      {word.examples.length > 0 && (
        <section>
          <h3>{t("word.examples")}</h3>
          <ul className="word-examples">
            {word.examples.map((example) => (
              <li key={example.text}>
                <Play text={example.text} language={word.language} label={t("word.playExample")} />
                <div>
                  <p lang={word.language}>{example.text}</p>
                  {example.translation && <p className="word-quiet">{example.translation}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** A romanization always; the phonetic signs a press away when the word already shows its marks or its romanization. */
function Pronunciation({ word }: { word: WordLookup }) {
  const { t } = useTranslation("exercise");
  const [open, setOpen] = useState(false);
  const { reading, ipa, language } = word;
  return (
    <p className="word-sound">
      {reading && !markedReading(word) && <span lang={language}>{reading}</span>}
      {reading && ipa && (
        <Button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t("word.pronunciation")}
        </Button>
      )}
      {ipa && (!reading || open) && <span>{ipa}</span>}
      <span>{language}</span>
    </p>
  );
}

/** Saves a word looked up as a card of its track. `saved`: one keeps this sense already. */
export function SaveWord(props: { card: Parameters<typeof api.saveCard>[0]; saved?: boolean; onSaved: () => void }) {
  const { t } = useTranslation("exercise");
  const queries = useQueryClient();
  const save = useMutation({
    mutationFn: () => api.saveCard(props.card),
    onSuccess: () => {
      props.onSaved();
      void queries.invalidateQueries({ queryKey: keys.cardsDue });
    },
    meta: { inlineError: true },
  });
  const said = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // The button that had the focus is gone.
    if (save.isSuccess && document.activeElement === document.body) said.current?.focus();
  }, [save.isSuccess]);
  if (props.saved || save.isSuccess)
    return (
      <p ref={said} tabIndex={-1} role="status" className="word-saved rise">
        <Icon svg={bookmarkIcon} />
        {t("word.saved")}
      </p>
    );
  return (
    <div className="row-actions">
      <Button className="button button-small" pending={save.isPending} onClick={() => save.mutate()}>
        <Icon svg={bookmarkAddIcon} />
        {t("word.save")}
      </Button>
      {save.error && (
        <ActionError>{save.error.message}</ActionError>
      )}
    </div>
  );
}
