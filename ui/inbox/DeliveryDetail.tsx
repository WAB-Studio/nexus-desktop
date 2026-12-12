import { useTranslation } from "react-i18next";
import type { InboxItem } from "../api/inbox";
import { Button } from "../common/Button";
import { stamp } from "../meetings/live";
import { logoFor } from "../window/icons";
import { Disclosure } from "../common/Disclosure";
import { formatDay } from "../common/dates";
import { amountOf, proposalOf } from "./delivery";
import { RecipientForm } from "./RecipientForm";

export type Verb = "accepted" | "rejected";

interface Props {
  item: InboxItem;
  /** Just decided: it stays on screen for a moment with its buttons off. */
  verb?: Verb;
  /** The decision on its way, if any. */
  busy: Verb | null;
  /** Edit pressed: the card is being read. */
  editing: boolean;
  onSettle: (verb: Verb) => void;
  onEdit: () => void;
  onRecipient: (save: () => Promise<unknown>) => Promise<unknown>;

}

/** The chosen delivery: what HomeFund proposes, the bank's message, and Accept, Edit or Reject (RF-12). */
export function DeliveryDetail({ item, verb, busy, editing, onSettle, onEdit, onRecipient }: Props) {
  const { t, i18n } = useTranslation();
  const proposal = proposalOf(item);
  const notDetected = item.notDetected ?? [];
  const amount = amountOf(item, i18n.language);
  const fields: [string, string | null | undefined][] = [
    ["account", [proposal.accountName, proposal.toAccountName].filter(Boolean).join(" → ")],
    ["category", proposal.categoryPath],
    ["date", proposal.date && formatDay(proposal.date.slice(0, 10), i18n.language)],
    ["description", proposal.description],
  ];
  return (
    <section className="panel inbox-detail" aria-labelledby={`delivery-${item.id}`}>
      {/* Off while its decision is on its way or made: the detail keeps its size and place. */}
      <fieldset className="inbox-detail-fields" disabled={verb !== undefined || busy !== null || editing}>
        <div className="inbox-detail-head">
          <img className="logo inbox-detail-logo" src={logoFor("homefund")} alt="" />
          <div>
            <h2 id={`delivery-${item.id}`}>
              {t("inbox.detailTitle", {
                kind: proposal.kind ? t(`inbox.kinds.${proposal.kind}`) : t("inbox.delivery"),
              })}
            </h2>
            <p className="item-meta">{t("inbox.received", { time: stamp(new Date(item.receivedAt).getTime()) })}</p>
          </div>
        </div>
        {amount && <p className="inbox-amount mono">{amount}</p>}
        <dl className="inbox-proposal">
          {fields.map(([name, value]) => (
            <div key={name} className="inbox-proposal-field">
              <dt>{t(`inbox.fields.${name}`)}</dt>
              <dd>{value || "—"}</dd>
            </div>
          ))}
        </dl>
        {item.place && (
          <p className="item-meta">
            {t("inbox.place")}: {item.place}
          </p>
        )}
        {notDetected.length > 0 && (
          <p className="inbox-warning">
            {t("inbox.notDetected", {
              fields: notDetected.map((field) => t(`homefund.fields.${field}`, { defaultValue: field })).join(", "),
            })}
          </p>
        )}
        {item.alreadyRecorded && <p className="inbox-warning">{t("inbox.alreadyRecorded")}</p>}
        <Disclosure className="inbox-message" summary={t("inbox.message")}>
          <p>{item.rawText}</p>
        </Disclosure>
        {item.extractedNumber && !item.recipientName && (
          <RecipientForm number={item.extractedNumber} onSave={onRecipient} />
        )}
        <div className="inbox-actions" role="group" aria-labelledby={`delivery-${item.id}`}>
          <Button
            className="button button-primary inbox-accept"
            pending={busy === "accepted"}
            onClick={() => onSettle("accepted")}
          >
            {t("inbox.accept")}
          </Button>
          <Button className="button" pending={editing} onClick={onEdit}>
            {t("inbox.edit")}
          </Button>
          <Button className="button button-danger" pending={busy === "rejected"} onClick={() => onSettle("rejected")}>
            {t("inbox.reject")}
          </Button>

        </div>
        {verb && (
          <p className="item-meta" role="status">
            {t(`inbox.${verb}`)}
          </p>
        )}
      </fieldset>
    </section>
  );
}
