import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { onInboxChanged } from "../api/inbox";
import { acceptWordCard, listWordCards, rejectWordCard, type WordCard } from "../api/wordCards";
import { logoFor } from "../window/icons";

const keyOf = (card: WordCard) => `${card.meetingId}/${card.word}`;

// RF-54: English words said in the meetings, each with the sentence it was said in, to save to WordBook or drop.
export function MeetingWords() {
  const { t } = useTranslation();
  const [cards, setCards] = useState<WordCard[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ key: string; code: string } | null>(null);

  const reload = () => listWordCards().then(setCards, () => setCards([]));
  useEffect(() => {
    reload();
    const stop = onInboxChanged(reload);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  const decide = async (card: WordCard, action: (card: WordCard) => Promise<void>) => {
    setBusy(keyOf(card));
    setFailed(null);
    try {
      await action(card);
    } catch (error) {
      setFailed({ key: keyOf(card), code: errorCode(error) });
    }
    setBusy(null);
    await reload();
  };

  if (cards.length === 0) return null;
  return (
    <section className="panel meeting-words" aria-labelledby="meeting-words-title">
      <h2 id="meeting-words-title" className="meeting-words-title">
        <img className="logo inbox-row-logo" src={logoFor("wordbook")} alt="" />
        {t("inbox.words.title")}
      </h2>
      <ul className="meeting-words-list">
        {cards.map((card) => (
          <li key={keyOf(card)} className="meeting-word">
            <fieldset className="inbox-detail-fields" disabled={busy === keyOf(card)}>
              <p className="item-title">
                {card.word} <span className="item-meta">{card.translations.join(", ")}</span>
              </p>
              <p className="item-meta">{card.definition}</p>
              <blockquote className="meeting-word-sentence">
                <p>{card.sentence}</p>
                <p className="item-meta">{card.sentenceTranslation}</p>
              </blockquote>
              {failed?.key === keyOf(card) && (
                <p className="inbox-notice" role="alert">
                  {t(`inbox.words.errors.${failed.code}`, { defaultValue: t("inbox.words.errors.failed") })}
                </p>
              )}
              <div className="inbox-actions" role="group" aria-label={card.word}>
                <button
                  type="button"
                  className="button button-primary inbox-accept"
                  onClick={() => decide(card, acceptWordCard)}
                >
                  {failed?.key === keyOf(card) && failed.code === "unavailable" ? t("inbox.retry") : t("inbox.words.save")}
                </button>
                <button type="button" className="button button-danger" onClick={() => decide(card, rejectWordCard)}>
                  {t("inbox.reject")}
                </button>
              </div>
            </fieldset>
          </li>
        ))}
      </ul>
    </section>
  );
}
