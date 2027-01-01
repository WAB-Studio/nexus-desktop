import { useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { ListedExercise } from "studyaid-client/api";
import { cardMinutes } from "studyaid-client/cards";
import { Button } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { keep, kept } from "../../common/kept";
import { useStatus } from "../data/status";
import { useCardsDue } from "./useCardsDue";

/** The tracks whose cards were offered, and the day they were. */
const OFFERED = "studyaid.cards.offered";
interface Offered {
  day: string;
  tracks: string[];
}

/** On the way into an exercise, a reminder of its track's cards of today: once a day for each track, whatever they answer.
 * `offer`: for the click on its link. */
export function useCardsFirst({ id, track }: Pick<ListedExercise, "id" | "track">) {
  const { t } = useTranslation("home");
  const navigate = useNavigate();
  const { data: status } = useStatus();
  const { data: due } = useCardsDue();
  const [asked, setAsked] = useState(false);
  const cards = due?.cards.filter((card) => card.track === track) ?? [];

  const offer = (event: MouseEvent) => {
    const day = new Date().toLocaleDateString("en-CA", { timeZone: status?.zone });
    const last = kept<Offered>(OFFERED);
    const tracks = last?.day === day ? last.tracks : [];
    if (!cards.length || tracks.includes(track)) return;
    event.preventDefault();
    keep(OFFERED, { day, tracks: [...tracks, track] } satisfies Offered);
    setAsked(true);
  };
  const dialog = asked && (
    <Dialog
      title={t("cards.reminder.title")}
      description={t("cards.reminder.text", { count: cards.length, minutes: cardMinutes(cards) })}
      onClose={() => setAsked(false)}
      actions={
        <>
          <Button className="button" onClick={() => void navigate(`/review?${new URLSearchParams({ track, exercise: id })}`)}>
            {t("cards.reminder.do")}
          </Button>
          <Button className="button" onClick={() => void navigate(`/exercises/${id}`)}>
            {t("cards.reminder.skip")}
          </Button>
        </>
      }
    />
  );
  return { offer, dialog };
}
