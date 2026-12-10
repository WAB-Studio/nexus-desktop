import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { onBarShown } from "../api/bar";
import { barReview, GRADES, gradeReview, type DueWord, type Grade } from "../api/review";
import "./Review.css";

/** RF-49: the due word the bar may show when it opens, and how to put it away. */
export function useReview(): [DueWord | null, () => void] {
  const [word, setWord] = useState<DueWord | null>(null);
  const showing = useRef(false);
  useEffect(() => {
    const stop = onBarShown(() => {
      if (showing.current) return;
      barReview().then(
        (due) => {
          showing.current = due !== null;
          setWord(due);
        },
        () => {},
      );
    });
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);
  const dismiss = useCallback(() => {
    showing.current = false;
    setWord(null);
  }, []);
  return [word, dismiss];
}

/** A small flashcard: the word and the sentence it was read in; revealed, its translation and WordBook's four grades. */
export function Review({ word, onDone }: { word: DueWord; onDone: () => void }) {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  const [failed, setFailed] = useState(false);
  // One command per card: a retry after an error sends the same id.
  const [id] = useState(() => crypto.randomUUID());

  const grade = (value: Grade) => {
    setFailed(false);
    gradeReview(id, word.word, value).then(onDone, () => setFailed(true));
  };

  return (
    <section className="review" aria-label={t("bar.review.label")}>
      <p className="review-title">{t("bar.review.label")}</p>
      <p className="review-word">{word.word}</p>
      {word.sentence && <p className="review-sentence">{word.sentence.text}</p>}
      {!revealed ? (
        <button type="button" className="bar-button review-reveal" onClick={() => setRevealed(true)}>
          {t("bar.review.reveal")}
        </button>
      ) : (
        <>
          {word.translation && <p className="review-answer">{word.translation}</p>}
          {word.sentence?.translation && <p className="review-sentence">{word.sentence.translation}</p>}
          <div className="review-grades">
            {GRADES.map((value) => (
              <button key={value} type="button" className={`bar-button review-grade review-grade-${value}`} onClick={() => grade(value)}>
                {t(`bar.review.grades.${value}`)}
              </button>
            ))}
          </div>
        </>
      )}
      {failed && (
        <p className="bar-line bar-notice" role="alert">
          {t("bar.review.failed")}
        </p>
      )}
    </section>
  );
}
