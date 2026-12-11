import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { acceptDelivery, deliveryCard, rejectDelivery, type InboxItem } from "../api/inbox";
import type { Card } from "../api/interpret";
import { Button } from "../common/Button";
import { Skeleton } from "../common/Skeleton";
import { useAction } from "../common/useAction";
import { moveFocus } from "../window/keys";
import { logoFor } from "../window/icons";
import { amountOf, deliveryMeta, deliveryName, deliveryTitle, hourMinute } from "./delivery";
import { DeliveryDetail, type Verb } from "./DeliveryDetail";
import { DeliveryEditor } from "./DeliveryEditor";
import { InboxNotes } from "./InboxNotes";
import { reloadInbox, useInbox } from "./store";
import { setChatOpen } from "../chat/chatOpen";
import "./inbox.css";

// Edit pressed on a notification or on the home: the window switches to the Inbox, which opens that delivery.
let requested: string | null = null;

// R4-16: how long a decided delivery stays in its place, so a second click of a double click lands on it, not on
// the next one moving up.
const SETTLE_MS = 1500;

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

// RF-12: the pending deliveries on the left, the chosen one on the right: accepted as proposed, edited as a card or
// rejected.
export function Inbox() {
  const { t, i18n } = useTranslation();
  const { items, error: listError } = useInbox();
  const [card, setCard] = useState<Card | null>(null);
  // Edit pressed on a notification: opened once the list has that delivery.
  const [wanted, setWanted] = useState(takeRequestedEdit);
  const [chosen, setChosen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // RF-39: an action HomeFund didn't answer, for Retry; nothing retries it in the background.
  const [retry, setRetry] = useState<(() => Promise<unknown>) | null>(null);
  // Accepted or rejected here: gone from the list at once, even while HomeFund's list still has them.
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
  const decide = (id: string) => setDecided((ids) => new Set(ids).add(id));
  // R4-16: a decision is bound to its delivery's id; while it is on its way that delivery's buttons are off.
  const inFlight = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlyMap<string, Verb>>(new Map());
  const [settled, setSettled] = useState<Settled[]>([]);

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
    await reloadInbox();
  };

  const editing = useAction((item: InboxItem) => run(async () => setCard(await deliveryCard(item))));
  const edit = (item: InboxItem) => void editing.run(item);
  const refreshing = useAction(() => run(async () => {}));
  const retrying = useAction((action: () => Promise<unknown>) => run(action));
  const pending = (items ?? []).filter((item) => !decided.has(item.id));

  const settle = (item: InboxItem, verb: Verb) => {
    if (inFlight.current.has(item.id)) return;
    const index = pending.indexOf(item);
    const mark = (on: boolean) => {
      if (on) inFlight.current.add(item.id);
      else inFlight.current.delete(item.id);
      setBusy((verbs) => {
        const next = new Map(verbs);
        if (on) next.set(item.id, verb);
        else next.delete(item.id);
        return next;
      });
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
  const current = rows.find(({ item }) => item.id === chosen) ?? rows[0];

  useEffect(() => {
    const item = wanted && items?.find((candidate) => candidate.id === wanted);
    if (item) {
      setWanted(null);
      setChosen(item.id);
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
          reloadInbox();
        }}
      />
    );
  }

  return (
    <section className="view inbox" aria-labelledby="inbox-title">
      <header className="view-header">
        <div>
          <h1 id="inbox-title">{t("inbox.title")}</h1>
          <p className="view-lead">{t("inbox.lead")}</p>
        </div>
        <div className="view-actions">
          {pending.length > 0 && (
            <button type="button" className="button button-primary" onClick={() => setChatOpen(true)}>
              {t("review.open")}
            </button>
          )}
          <Button className="button" pending={refreshing.pending} onClick={() => void refreshing.run()}>
            {t("inbox.refresh")}
          </Button>
        </div>
      </header>
      {(notice ?? listError) && (
        <p className="inbox-notice" role="alert">
          {t(`inbox.errors.${notice ?? listError}`, { defaultValue: t("inbox.errors.failed") })}{" "}
          {retry && (
            <Button
              className="button button-small"
              pending={retrying.pending}
              onClick={() => void retrying.run(retry)}
            >
              {t("inbox.retry")}
            </Button>
          )}
        </p>
      )}
      <InboxNotes />
      {items === null ? (
        // HomeFund is across the network: show the list's shape rather than nothing.
        !listError && <Skeleton />
      ) : rows.length === 0 ? (
        // A list that couldn't be read isn't an empty one.
        !listError && <p className="view-message">{t("inbox.empty")}</p>
      ) : (
        <div className="inbox-layout">
          <ul className="panel inbox-list" aria-label={t("inbox.title")} onKeyDown={moveFocus}>
            {rows.map(({ item, verb }) => (
              <li key={item.id}>
                <button
                  type="button"
                  data-item
                  className="inbox-row"
                  aria-current={item === current.item ? "true" : undefined}
                  onClick={() => setChosen(item.id)}
                >
                  <img className="logo inbox-row-logo" src={logoFor("homefund")} alt="" />
                  <span className="item-text">
                    <span className="item-title">{deliveryTitle(item)}</span>
                    <span className="item-meta">{deliveryMeta(item, t)}</span>
                  </span>
                  <span className="inbox-row-end">
                    <span className="mono">{amountOf(item, i18n.language)}</span>
                    {verb ? (
                      <span className="chip chip-ok">{t(`inbox.${verb}`)}</span>
                    ) : (
                      <span className="item-time mono">{hourMinute(new Date(item.receivedAt).getTime())}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <DeliveryDetail
            key={current.item.id}
            item={current.item}
            verb={current.verb}
            busy={busy.get(current.item.id) ?? null}
            editing={editing.pending}

            onSettle={(verb) => settle(current.item, verb)}
            onEdit={() => edit(current.item)}
            onRecipient={run}
          />
        </div>
      )}
    </section>
  );
}
