import { useEffect, useState } from "react";
import { cardProblems, type Card, type CardProblems } from "../api/interpret";

/**
 * What keeps the card from being saved, as the core said after the person's last change (the previous answer stays
 * until the new one arrives, so nothing flickers). Null until the first answer.
 */
export function useCardProblems(card: Card) {
  const [problems, setProblems] = useState<CardProblems | null>(null);
  useEffect(() => {
    let live = true;
    cardProblems(card).then(
      (answer) => live && setProblems(answer),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [card]);
  return problems;
}

/** Enter and Accept ask about the card as it is now. A check that fails leaves it to `confirm`, which says why. */
export const canSave = (card: Card) =>
  cardProblems(card).then(
    (problems) => problems.canSave,
    () => true,
  );
