import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import edit from "@fluentui/svg-icons/icons/edit_20_regular.svg?raw";
import { errorCode } from "../api/errors";
import { Button } from "../common/Button";
import { Skeleton } from "../common/Skeleton";
import { acceptDelivery, type InboxItem } from "../api/inbox";
import { requestEdit } from "../inbox/Inbox";
import { amountOf, deliveryMeta, deliveryName, deliveryTitle } from "../inbox/delivery";
import { reloadInbox, useInbox } from "../inbox/store";
import { setChatOpen } from "../chat/chatOpen";
import { logoFor } from "../window/icons";
import { navigate } from "../window/navigate";

// The first deliveries only; the Inbox has them all.
const SHOWN = 3;
// R4-16: an accepted row stays in its place for a moment, so a double click's second click doesn't land on the next.
const SETTLE_MS = 1500;

/**
 * The Inbox's first deliveries, each accepted as proposed or opened in the Inbox to edit (RF-12); all of them are
 * reviewed at once by talking to Claude (RF-61).
 */
export function InboxPreview() {
  const { t, i18n } = useTranslation();
  const { items, error } = useInbox();
  const [settled, setSettled] = useState<{ item: InboxItem; index: number }[]>([]);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const inFlight = useRef(new Set<string>());

  if (items === null) {
    return error ? null : (

      <section className="panel home-inbox" aria-label={t("inbox.title")}>
        <Skeleton count={SHOWN} />
      </section>
    );
  }
  const done = new Set(settled.map(({ item }) => item.id));
  const rows = items.filter(({ id }) => !done.has(id));
  for (const { item, index } of [...settled].sort((a, b) => a.index - b.index)) rows.splice(index, 0, item);
  rows.length = Math.min(rows.length, SHOWN);

  const accept = (item: InboxItem) => {
    if (inFlight.current.has(item.id)) return;
    const index = rows.indexOf(item);
    inFlight.current.add(item.id);
    setBusy(new Set(inFlight.current));
    setNotice(null);
    acceptDelivery(item.id, deliveryName(item, i18n.language))
      .then(
        () => {
          setSettled((rows) => [...rows, { item, index }]);
          window.setTimeout(() => setSettled((rows) => rows.filter((row) => row.item.id !== item.id)), SETTLE_MS);
        },
        (error) => setNotice(errorCode(error)),
      )
      .finally(() => {
        inFlight.current.delete(item.id);
        setBusy(new Set(inFlight.current));
        reloadInbox();
      });
  };

  const open = (item: InboxItem) => {
    requestEdit(item.id);
    navigate("inbox");
  };

  return (
    <section className="panel home-inbox" aria-labelledby="home-inbox">
      <div className="panel-header">
        <h2 id="home-inbox">
          {t("inbox.title")}{" "}
          {items.length > 0 && <span className="heading-faint">· {t("window.home.toReview", { count: items.length })}</span>}
        </h2>
        <span className="row-actions">
          {items.length > 0 && (
            <button type="button" className="button button-small button-primary" onClick={() => setChatOpen(true)}>
              {t("review.open")}
            </button>
          )}
          <button type="button" className="link" onClick={() => navigate("inbox")}>
            {t("window.home.seeAll")}
          </button>
        </span>
      </div>
      {notice && (
        <p className="home-notice" role="alert">
          {t(`inbox.errors.${notice}`, { defaultValue: t("inbox.errors.failed") })}
        </p>
      )}
      {rows.length === 0 && <p className="view-message">{t("window.home.inboxEmpty")}</p>}
      {rows.map((item) => {
        const accepted = done.has(item.id);
        return (
          <div key={item.id} className="item">
            <img className="logo home-logo" src={logoFor("homefund")} alt="" />
            <div className="item-text">
              <div className="item-title" id={`home-${item.id}`}>
                {deliveryTitle(item)}
              </div>
              <div className="item-meta">{deliveryMeta(item, t)}</div>
            </div>
            <span className="mono">{amountOf(item, i18n.language)}</span>
            {accepted ? (
              <span className="chip chip-ok" role="status">
                {t("inbox.accepted")}
              </span>
            ) : (
              <span className="row-actions" role="group" aria-labelledby={`home-${item.id}`}>
                <Button
                  className="button button-small"
                  pending={busy.has(item.id)}
                  onClick={() => accept(item)}
                >
                  {t("inbox.accept")}
                </Button>

                <button
                  type="button"
                  className="button button-small button-icon"
                  aria-label={t("inbox.edit")}
                  title={t("inbox.edit")}
                  onClick={() => open(item)}
                >
                  <span aria-hidden dangerouslySetInnerHTML={{ __html: edit }} />
                </button>
              </span>
            )}
          </div>
        );
      })}
    </section>
  );
}
