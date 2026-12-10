import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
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

// R4-16: how long a decided delivery stays in its place, so a second click of a double click lands on it, not on
// the next one moving up.
const SETTLE_MS = 1500;

type Verb = "accepted" | "rejected";

/** A delivery just accepted or rejected, kept where it was in the list for `SETTLE_MS`. */
interface Settled {
  item: InboxItem;
  verb: Verb;
  index: number;
}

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
  const { t, i18n } = useTranslation();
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
  // R4-16: a decision is bound to its delivery's id; while it is on its way that row's buttons are off.
  const inFlight = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [settled, setSettled] = useState<Settled[]>([]);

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

  const settle = (item: InboxItem, verb: Verb) => {
    if (inFlight.current.has(item.id)) return;
    const index = pending.indexOf(item);
    const mark = (on: boolean) => {
      if (on) inFlight.current.add(item.id);
      else inFlight.current.delete(item.id);
      setBusy(new Set(inFlight.current));
    };
    mark(true);
    run(async () => {
      try {
        // R4-17: the History names what was decided.
        const name = deliveryName(item, i18n.language);
        await (verb === "accepted" ? acceptDelivery(item.id, name) : rejectDelivery(item.id, name));
        decide(item.id);
        setSettled((rows) => [...rows, { item, verb, index }]);
        window.setTimeout(() => setSettled((rows) => rows.filter((row) => row.item.id !== item.id)), SETTLE_MS);
      } finally {
        mark(false);
      }
    });
  };

  // The decided deliveries stay in their places for a moment: nothing moves under the pointer.
  const rows: { item: InboxItem; verb?: Verb }[] = pending.map((item) => ({ item }));
  for (const row of [...settled].sort((a, b) => a.index - b.index)) {
    rows.splice(Math.min(row.index, rows.length), 0, row);
  }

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
      ) : rows.length === 0 ? (
        // A list that couldn't be read isn't an empty one.
        !listError && <p className="view-message">{t("inbox.empty")}</p>
      ) : (
        <ul className="inbox-list">
          {rows.map(({ item, verb }) => (
            <li key={item.id} className="delivery">
              {/* Off while its decision is on its way or made: the row keeps its size and place. */}
              <fieldset className="delivery-fields" disabled={verb !== undefined || busy.has(item.id)}>
                <Summary item={item} />
                {item.extractedNumber && !item.recipientName && (
                  <RecipientForm number={item.extractedNumber} onSave={run} />
                )}
                {/* Every delivery has the same three buttons: the group names which one they act on. */}
                <div className="inbox-actions" role="group" aria-labelledby={`delivery-${item.id}`}>
                  <button type="button" className="inbox-button button-primary" onClick={() => settle(item, "accepted")}>
                    {t("inbox.accept")}
                  </button>
                  <button type="button" className="inbox-button" onClick={() => edit(item)}>
                    {t("inbox.edit")}
                  </button>
                  <button type="button" className="inbox-button" onClick={() => settle(item, "rejected")}>
                    {t("inbox.reject")}
                  </button>
                  {verb && (
                    <span className="delivery-line inbox-decided" role="status">
                      {t(`inbox.${verb}`)}
                    </span>
                  )}
                </div>
              </fieldset>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// A field HomeFund leaves out reads as empty.
const proposalOf = (item: InboxItem): Partial<InboxItem["proposal"]> => item.proposal ?? {};

// An unknown currency code shows the amount alone instead of throwing.
function amountOf(item: InboxItem, locale: string) {
  const { amountCents, currency } = proposalOf(item);
  return typeof amountCents === "number" ? formatMoney(amountCents, currency ?? undefined, locale) : null;
}

/** "45.900 COP · Market": the amount and what it was, else its account or the bank's message. */
function deliveryName(item: InboxItem, locale: string) {
  const { description, accountName } = proposalOf(item);
  return [amountOf(item, locale), description || accountName || item.rawText.slice(0, 80)].filter(Boolean).join(" · ");
}

/** What a delivery proposes, in order: date, amount, kind, account, category, description. */
function proposalParts(item: InboxItem, t: TFunction, locale: string): string[] {
  const proposal = proposalOf(item);
  const account = [proposal.accountName, proposal.toAccountName].filter(Boolean).join(" → ");
  return [
    proposal.date,
    amountOf(item, locale),
    proposal.kind && t(`inbox.kinds.${proposal.kind}`),
    account,
    proposal.categoryPath,
    proposal.description,
  ].filter((part): part is string => Boolean(part));
}

function Summary({ item }: { item: InboxItem }) {
  const { t, i18n } = useTranslation();
  const notDetected = item.notDetected ?? [];
  const parts = proposalParts(item, t, i18n.language);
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
