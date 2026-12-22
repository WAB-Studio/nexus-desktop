import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Track } from "studyaid-client/api";
import { knownShare, MAX_PAGE_CHARS, type SourceView } from "studyaid-client/reading";
import { Button } from "../../common/Button";
import { TextBox } from "../../common/TextBox";
import { api } from "../data/client";
import { typingProps } from "../keyboard/typing";
import { coverage, segment, wordKey } from "../lib/segment";
import { useDraft, useReadingWrite } from "./useReading";
import { Words } from "./Words";

interface Page {
  text: string;
  unknown: string[];
}

/** The one-page test: a page pasted and every word of it not known, each marked wherever it appears. Nothing is looked
 * up. */
export function CoverageTest({ track, book, onClose }: { track: Track; book?: SourceView; onClose: () => void }) {
  const { t } = useTranslation("home");
  const id = useId();
  const language = track.targetLanguage!;
  const write = useReadingWrite();
  const [draft, setDraft] = useDraft<Page>("page", `${track.id}/${book?.id ?? ""}`);
  /** The page as it was saved: it stays to be read, and is no draft any more. */
  const [saved, setSaved] = useState<Page | null>(null);
  const { text, unknown } = draft ?? saved ?? { text: "", unknown: [] };
  const tokens = useMemo(() => segment(text, language), [text, language]);
  const marked = new Set(unknown);
  const facts = coverage(tokens, marked, language);
  const change = (page: Page) => {
    if (write.isPending) return;
    setSaved(null);
    setDraft(page);
  };
  const keyAt = (index: number) => wordKey(tokens[index].text, language);

  return (
    <section aria-labelledby={`${id}-title`} className="panel reading-test rise">
      <div className="panel-header">
        <h2 id={`${id}-title`}>{t("reading.test.title")}</h2>
        <Button className="button button-small button-ghost" onClick={onClose}>
          {t("reading.test.close")}
        </Button>
      </div>
      <p className="word-quiet">{t("reading.test.intro")}</p>
      <div className="reading-field">
        <label htmlFor={id}>{t("reading.test.page")}</label>
        <TextBox
          {...typingProps("phonetic", language)}
          id={id}
          rows={5}
          maxLength={MAX_PAGE_CHARS}
          readOnly={write.isPending}
          value={text}
          onChange={(event) => change({ text: event.target.value, unknown })}
        />
      </div>
      {facts.words > 0 && (
        <>
          <p lang={language} className="reading-text">
            <Words
              tokens={tokens}
              isOn={(index) => marked.has(keyAt(index))}
              onTap={(index) => {
                const key = keyAt(index);
                change({ text, unknown: marked.has(key) ? unknown.filter((word) => word !== key) : [...unknown, key] });
              }}
            />
          </p>
          <p aria-live="polite">{t("reading.test.result", { ...facts, percent: knownShare(facts) })}</p>
          <div className="row-actions">
            <Button
              className="button button-small"
              disabled={saved !== null}
              pending={write.isPending}
              onClick={() =>
                write
                  .mutateAsync(() => api.sampleCoverage({ track: track.id, ...(book && { sourceId: book.id }), ...facts }))
                  .then(
                    () => {
                      setSaved({ text, unknown });
                      setDraft(null);
                    },
                    () => {},
                  )
              }
            >
              {t("reading.test.save")}
            </Button>
            {saved && (
              <span role="status" className="word-quiet rise">
                {t("reading.test.saved")}
              </span>
            )}
            {write.error && (
              <span role="alert" className="word-error rise">
                {write.error.message}
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
