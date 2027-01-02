import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { CardsDue, DueCard } from "studyaid-client/api";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { Capybara } from "../capybara/Capybara";
import { Asks } from "../common/Asks";
import { keys } from "../data/client";
import { useKeyboard } from "../keyboard/useKeyboard";
import { nearDay } from "../lib/time";
import { usePreparedVoice } from "../voice/voices";
import "./cards.css";
import { CardView } from "./CardView";
import { useCardsDue } from "./useCardsDue";

/** Today's cards, one at a time; on the way into an exercise (`?track=…&exercise=…`), those of its track, and then it opens. */
export default function CardsPage() {
  const { t } = useTranslation(["home", "translation"]);
  const [params] = useSearchParams();
  const exercise = params.get("exercise");
  const { data, cards, error, refetch, card, next } = useCard(params.get("track"));
  const navigate = useNavigate();
  const done = !!data && !card;
  useEffect(() => {
    if (done && exercise) void navigate(`/exercises/${exercise}`, { replace: true });
  }, [done, exercise, navigate]);
  const place = useRef<HTMLDivElement>(null);
  const [reviewed, setReviewed] = useState(false);
  const keyboard = useKeyboard([card?.language]);
  usePreparedVoice(cards?.find(({ mode }) => mode === "listen" || mode === "say")?.language);
  return (
    <div className="view cards">
      <div className="view-header">
        <h1>{t("review.title")}</h1>
        {card && (
          <div className="cards-tools">
            <span className="cards-left">{t("review.left", { count: cards?.length })}</span>
            {keyboard.button}
            {exercise && (
              <Link className="button button-small" to={`/exercises/${exercise}`} replace>
                {t("review.toExercise")}
              </Link>
            )}
          </div>
        )}
      </div>
      {error && <LoadError message={error.message} onRetry={refetch} />}
      {!data && !error && <Skeleton shape="cards" count={1} />}
      {/* The focus waits here for the next card, whose buttons are not the ones just pressed. */}
      <div ref={place} tabIndex={-1} className="cards-place">
        {card ? (
          <Asks>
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
          </Asks>
        ) : (
          data &&
          !exercise && (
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

/** The queue (`track`: only its cards), and the card on screen: its first, and the same one until the student is done with it, whatever another PC
 * or a reconnection does to the queue meanwhile. */
function useCard(track: string | null) {
  const queries = useQueryClient();
  const { data, error, refetch } = useCardsDue();
  const cards = track ? data?.cards.filter((card) => card.track === track) : data?.cards;
  const [held, setHeld] = useState<DueCard>();
  // Its back may come translated while it shows; asked in another way it would be another question.
  const now = cards?.find(({ id, mode }) => id === held?.id && mode === held.mode);
  const card = now ?? held ?? cards?.[0];
  if (card !== held) setHeld(card);

  const next = async () => {
    const { isError } = await refetch();
    // Without a server to say what follows, at least the one that is done does not come back.
    if (isError)
      queries.setQueryData<CardsDue>(keys.cardsDue, (due) => due && { ...due, cards: due.cards.filter(({ id }) => id !== card?.id) });
    flushSync(() => setHeld(undefined));
  };
  return { data, cards, error, refetch, card, next };
}
