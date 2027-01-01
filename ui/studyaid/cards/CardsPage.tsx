import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { CardsDue, DueCard } from "studyaid-client/api";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { Capybara } from "../capybara/Capybara";
import { api, keys } from "../data/client";
import { useKeyboard } from "../keyboard/useKeyboard";
import { nearDay } from "../lib/time";
import "./cards.css";
import { CardView } from "./CardView";

/** Today's cards, one at a time. */
export default function CardsPage() {
  const { t } = useTranslation(["home", "translation"]);
  const { data, error, refetch, card, next } = useCard();
  const place = useRef<HTMLDivElement>(null);
  const [reviewed, setReviewed] = useState(false);
  const keyboard = useKeyboard([card?.language]);
  return (
    <div className="view cards">
      <div className="view-header">
        <h1>{t("review.title")}</h1>
        {card && (
          <div className="cards-tools">
            <span className="cards-left">{t("review.left", { count: data?.cards.length })}</span>
            {keyboard.button}
          </div>
        )}
      </div>
      {error && <LoadError message={error.message} onRetry={refetch} />}
      {!data && !error && <Skeleton shape="cards" count={1} />}
      {/* The focus waits here for the next card, whose buttons are not the ones just pressed. */}
      <div ref={place} tabIndex={-1} className="cards-place">
        {card ? (
          <CardView
            // The next one starts with its answer hidden.
            key={card.id}
            card={card}
            onDone={async (counts) => {
              if (counts) setReviewed(true);
              await next();
              place.current?.focus();
            }}
          />
        ) : (
          data && (
            <div className="cards-done rise">
              {reviewed && <Capybara scene="fishing" />}
              <p>{t("review.allDone")}</p>
              {data.next && (
                <p className="cards-next">{t("studyaid.view.cardsNext", { ns: "translation", day: nearDay(data.next.day), count: data.next.count })}</p>
              )}
              <Link className="button button-small" to="/">
                {t("review.back")}
              </Link>
            </div>
          )
        )}
      </div>
      {card && keyboard.card}
    </div>
  );
}

/** The queue, and the card on screen: its first, and the same one until the student is done with it, whatever another PC
 * or a reconnection does to the queue meanwhile. */
function useCard() {
  const queries = useQueryClient();
  const { data, error, refetch } = useQuery({ queryKey: keys.cardsDue, queryFn: api.dueCards });
  const [held, setHeld] = useState<DueCard>();
  // Its back may come translated while it shows; asked in another way it would be another question.
  const now = data?.cards.find(({ id, mode }) => id === held?.id && mode === held.mode);
  const card = now ?? held ?? data?.cards[0];
  if (card !== held) setHeld(card);

  const next = async () => {
    const { isError } = await refetch();
    // Without a server to say what follows, at least the one that is done does not come back.
    if (isError)
      queries.setQueryData<CardsDue>(keys.cardsDue, (due) => due && { ...due, cards: due.cards.filter(({ id }) => id !== card?.id) });
    flushSync(() => setHeld(undefined));
  };
  return { data, error, refetch, card, next };
}
