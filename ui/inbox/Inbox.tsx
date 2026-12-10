import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import {
  acceptDelivery,
  deliveryCard,
  listInbox,
  onInboxChanged,
  rejectDelivery,
  type InboxItem,
} from "../api/inbox";
import type { Card } from "../api/interpret";
import { formatMoney } from "../cards/money";
import { DeliveryEditor } from "./DeliveryEditor";
import { RecipientForm } from "./RecipientForm";
import "./inbox.css";

// Edit pressed on a notification: the window switches to the Inbox, which opens that delivery when it mounts.
let requested: string | null = null;

export function requestEdit(id: string) {
  requested = id;
}

function takeRequestedEdit() {
  const id = requested;
  requested = null;
  return id;
}

// RF-12: the pending deliveries, each accepted as proposed, edited as a card or rejected.
export function Inbox() {
  const { t } = useTranslation();
  // `null` until the first read answers.
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  // Edit pressed on a notification: opened once the list has that delivery.
  const [wanted, setWanted] = useState(takeRequestedEdit);
  const [notice, setNotice] = useState<string | null>(null);
  // Why the list couldn't be read; cleared by the next read that works, whatever started it.
  const [listError, setListError] = useState<string | null>(null);
  // RF-39: an action HomeFund didn't answer, for Retry; nothing retries it in the background.
  const [retry, setRetry] = useState<(() => Promise<unknown>) | null>(null);
  // Accepted or rejected here: gone from the list at once, even while HomeFund's list still has them.
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
  const decide = (id: string) => setDecided((ids) => new Set(ids).add(id));

  const load = useCallback(
    () =>
      listInbox().then(
        (items) => {
          setItems(items);
          setListError(null);
        },
        (error) => setListError(errorCode(error)),
      ),
    [],
  );

  const run = async (action: () => Promise<unknown>) => {
    setNotice(null);
    setRetry(null);
    try {
      await action();
    } catch (error) {
      const code = errorCode(error);
      setNotice(code);
      if (code === "unavailable") setRetry(() => action);
    }
    await load();
  };

  const edit = (item: InboxItem) => run(async () => setCard(await deliveryCard(item)));
  const pending = (items ?? []).filter((item) => !decided.has(item.id));

  useEffect(() => {
    load();
    const stop = onInboxChanged(load);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, [load]);

  useEffect(() => {
    const item = wanted && items?.find((candidate) => candidate.id === wanted);
    if (item) {
      setWanted(null);
      edit(item);
    }
  }, [wanted, items]);

  if (card) {
    return (
      <DeliveryEditor
        card={card}
        onAccepted={() => decide(String(card.command.payload.id))}
        onClose={() => {
          setCard(null);
          load();
        }}
      />
    );
  }

  return (
    <section className="view view-wide inbox" aria-labelledby="inbox-title">
      <header className="view-header">
        <h1 id="inbox-title">
          {t("inbox.title")}
        </h1>
        <button type="button" className="inbox-button" onClick={() => run(async () => {})}>
          {t("inbox.refresh")}
        </button>
      </header>
      {(notice ?? listError) && (
        <p className="inbox-notice" role="alert">
          {t(`inbox.errors.${notice ?? listError}`, { defaultValue: t("inbox.errors.failed") })}{" "}
          {retry && (
            <button type="button" className="inbox-button" onClick={() => run(retry)}>
              {t("inbox.retry")}
            </button>
          )}
        </p>
      )}
      {items === null ? (
        // HomeFund is across the network: say it's being read rather than show nothing.
        !listError && (
          <p className="view-message" role="status">
            {t("inbox.loading")}
          </p>
        )
      ) : pending.length === 0 ? (
        // A list that couldn't be read isn't an empty one.
        !listError && <p className="view-message">{t("inbox.empty")}</p>
      ) : (
        <ul className="inbox-list">
          {pending.map((item) => (
            <li key={item.id} className="delivery">
              <Summary item={item} />
              {item.extractedNumber && !item.recipientName && (
                <RecipientForm number={item.extractedNumber} onSave={run} />
              )}
              {/* Every delivery has the same three buttons: the group names which one they act on. */}
              <div className="inbox-actions" role="group" aria-labelledby={`delivery-${item.id}`}>
                <button
                  type="button"
                  className="inbox-button button-primary"
                  onClick={() => run(() => acceptDelivery(item.id).then(() => decide(item.id)))}
                >
                  {t("inbox.accept")}
                </button>
                <button type="button" className="inbox-button" onClick={() => edit(item)}>
                  {t("inbox.edit")}
                </button>
                <button type="button" className="inbox-button" onClick={() => run(() => rejectDelivery(item.id).then(() => decide(item.id)))}>
                  {t("inbox.reject")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Summary({ item }: { item: InboxItem }) {
  const { t, i18n } = useTranslation();
  // A field HomeFund leaves out reads as empty.
  const proposal: Partial<InboxItem["proposal"]> = item.proposal ?? {};
  const notDetected = item.notDetected ?? [];
  // An unknown currency code shows the amount alone instead of throwing.
  const amount =
    typeof proposal.amountCents === "number"
      ? formatMoney(proposal.amountCents, proposal.currency ?? undefined, i18n.language)
      : null;
  const account = [proposal.accountName, proposal.toAccountName].filter(Boolean).join(" → ");
  const parts = [
    proposal.date,
    amount,
    proposal.kind && t(`inbox.kinds.${proposal.kind}`),
    account,
    proposal.categoryPath,
    proposal.description,
  ].filter(Boolean);
  return (
    <>
      <p id={`delivery-${item.id}`} className="delivery-summary">
        {parts.map((part) => (
          <span key={part}>{part}</span>
        ))}
      </p>
      <p className="delivery-line">
        {t("inbox.message")}: {item.rawText}
      </p>
      {item.place && (
        <p className="delivery-line">
          {t("inbox.place")}: {item.place}
        </p>
      )}
      {notDetected.length > 0 && (
        <p className="delivery-line delivery-warning">
          {t("inbox.notDetected", {
            fields: notDetected
              .map((field) => t(`homefund.fields.${field}`, { defaultValue: field }))
              .join(", "),
          })}
        </p>
      )}
      {item.alreadyRecorded && <p className="delivery-line delivery-warning">{t("inbox.alreadyRecorded")}</p>}
    </>
  );
}
