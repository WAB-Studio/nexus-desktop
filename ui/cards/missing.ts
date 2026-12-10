import type { Card } from "../api/interpret";

/** Required fields the phrase didn't give and the person hasn't filled yet: Save waits for them. */
export const stillMissing = (card: Card) =>
  (card.missing ?? []).filter((name) => {
    const value = card.command.payload[name];
    return value === null || value === undefined || value === "";
  });
