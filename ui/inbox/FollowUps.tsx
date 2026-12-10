import { useState } from "react";
import { useTranslation } from "react-i18next";
import { followUpCard, settleFollowUp, type FollowUp } from "../api/followUps";
import type { Card } from "../api/interpret";
import { confirm } from "../api/outbox";
import { logoFor } from "../window/icons";

interface Props {
  items: FollowUp[];
  /** Runs a decision, showing its error with Retry, then reads the Inbox again. */
  run: (action: () => Promise<unknown>) => Promise<void>;
  onEdit: (card: Card, id: string) => void;
}

const LOGOS = { note: "nodex", payment: "homefund", reminder: "meetings" } as const;

// RF-45: the user's own action items of each meeting, accepted as proposed, edited as a card or rejected. A reminder
// has no card: its date is set here.
export function FollowUps({ items, run, onEdit }: Props) {
  const { t } = useTranslation();
  const [dates, setDates] = useState<Record<string, string>>({});
  if (items.length === 0) return null;

  const dateOf = (item: FollowUp) => dates[item.id] ?? item.dueDate ?? "";
  // A card missing something the meeting didn't say (a payment's account) opens to be filled in.
  const send = async (item: FollowUp, edit: boolean) => {
    const card = await followUpCard(item.id);
    if (edit || (card.missing?.length ?? 0) > 0) return onEdit(card, item.id);
    await confirm(card.command, card.labels);
    await settleFollowUp(item.id, true);
  };
  const accept = (item: FollowUp) =>
    run(() => (item.kind === "reminder" ? settleFollowUp(item.id, true, dateOf(item)) : send(item, false)));

  return (
    <section className="panel inbox-follow-ups" aria-labelledby="follow-ups-title">
      <h2 id="follow-ups-title">{t("inbox.followUps.title")}</h2>
      <ul className="inbox-follow-up-list">
        {items.map((item) => (
          <li key={item.id} className="inbox-follow-up">
            <img className="logo inbox-row-logo" src={logoFor(LOGOS[item.kind])} alt="" />
            <span className="item-text">
              <span className="item-title">{item.statement}</span>
              <span className="item-meta">
                {t(`inbox.followUps.kinds.${item.kind}`)} · {t("inbox.followUps.from", { meeting: item.meetingTitle })}
                {item.kind !== "reminder" && item.dueDate && ` · ${item.dueDate}`}
              </span>
            </span>
            {item.kind === "reminder" && (
              <input
                type="date"
                className="inbox-field"
                aria-label={t("inbox.followUps.date")}
                value={dateOf(item)}
                onChange={(event) => setDates((all) => ({ ...all, [item.id]: event.target.value }))}
              />
            )}
            <span className="inbox-actions">
              <button
                type="button"
                className="button button-primary button-small"
                disabled={item.kind === "reminder" && !dateOf(item)}
                onClick={() => accept(item)}
              >
                {t("inbox.accept")}
              </button>
              {item.kind !== "reminder" && (
                <button type="button" className="button button-small" onClick={() => run(() => send(item, true))}>
                  {t("inbox.edit")}
                </button>
              )}
              <button
                type="button"
                className="button button-danger button-small"
                onClick={() => run(() => settleFollowUp(item.id, false))}
              >
                {t("inbox.reject")}
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
