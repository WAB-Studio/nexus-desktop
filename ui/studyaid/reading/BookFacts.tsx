import bookmarkIcon from "@fluentui/svg-icons/icons/bookmark_16_regular.svg?raw";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { knownShare, type SourceView } from "studyaid-client/reading";
import { Disclosure } from "../../common/Disclosure";
import { Icon } from "../../common/Icon";
import { shortDate } from "../lib/time";

/** What the student did with the book: the chapters read, its one-page tests and the words looked up, by chapter. */
export function BookFacts({ book }: { book: SourceView }) {
  const { t } = useTranslation("home");
  const id = useId();
  const { read, coverage, chapters, language } = book;
  return (
    <section className="panel reading-facts">
      <h2>{t("reading.readHeading")}</h2>
      {read.length > 0 ? (
        <ul className="reading-read">
          {read.map(({ chapter, day, repeat }, index) => (
            <li key={index}>{t(repeat ? "reading.readLineRepeat" : "reading.readLine", { chapter, day: shortDate(day) })}</li>
          ))}
        </ul>
      ) : (
        <p className="word-quiet">{t("reading.readNone")}</p>
      )}
      {coverage.length > 0 && (
        <>
          <h2>{t("reading.test.heading")}</h2>
          <ul>
            {coverage.map((sample, index) => (
              <li key={index}>
                {t("reading.test.line", { day: shortDate(sample.day), words: sample.words, marked: sample.marked, percent: knownShare(sample) })}
              </li>
            ))}
          </ul>
        </>
      )}
      <section aria-labelledby={id}>
        <h2 id={id}>{t("reading.words")}</h2>
        {chapters.length === 0 && <p className="word-quiet">{t("reading.wordsNone")}</p>}
        {chapters.map(({ chapter, words }, index) => (
          <Disclosure
            key={chapter ?? "none"}
            open={index === 0}
            summary={chapter === null ? t("reading.wordsNoChapter") : t("reading.wordsChapter", { chapter })}
          >
            <ul className="reading-words">
              {words.map(({ text, lemma, meaning, saved }) => (
                <li key={text}>
                  <span lang={language} className="reading-word">
                    {text}
                  </span>
                  {lemma.toLowerCase() !== text.toLowerCase() && (
                    <span lang={language} className="word-quiet">
                      ({lemma})
                    </span>
                  )}
                  <span className="reading-meaning" title={meaning}>
                    {meaning}
                  </span>
                  {saved && (
                    <span role="img" aria-label={t("reading.wordSaved")} title={t("reading.wordSaved")}>
                      <Icon svg={bookmarkIcon} small />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Disclosure>
        ))}
      </section>
    </section>
  );
}
