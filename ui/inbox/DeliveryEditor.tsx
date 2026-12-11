import { useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode, errorDetail } from "../api/errors";
import { interpret, type Card } from "../api/interpret";
import { confirm } from "../api/outbox";
import { CardView } from "../cards/CardView";
import { Button } from "../common/Button";
import { editCard } from "../cards/edit";
import { canSave } from "../cards/problems";
import type { Edit } from "../cards/Field";

interface Props {
  card: Card;
  onAccepted: () => void;
  onClose: () => void;
}

// Edit (RF-12): the delivery's card, corrected by text or by hand like the bar's; Enter saves, Esc closes.
export function DeliveryEditor({ card: first, onAccepted, onClose }: Props) {
  const { t } = useTranslation();
  const [card, setCard] = useState(first);
  // Remounts the card on every correction, so its fields start from the new values.
  const [version, setVersion] = useState(0);
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // The field Nexus's own check refused, named in the notice (nothing reached HomeFund).
  const [invalid, setInvalid] = useState<string | null>(null);
  const fail = (error: unknown) => {
    setNotice(errorCode(error));
    // `invalid_payload` comes as "/field: reason".
    setInvalid(errorDetail(error)?.match(/^\/(\w+)/)?.[1] ?? null);
  };

  // RF-39: HomeFund didn't answer, so it may have accepted it under this id: only Retry or Close, never a change.
  const unanswered = notice === "unavailable";

  // While a correction is being read there is no card to accept yet.
  const save = async () => {
    if (!thinking && !sending && (await canSave(card))) deliver();
  };
  const deliver = async () => {
    setSending(true);
    setNotice(null);
    try {
      await confirm(card.command, card.labels);
      onAccepted();
      onClose();
    } catch (error) {
      fail(error);
    }
    setSending(false);
  };

  const correct = async (phrase: string) => {
    setThinking(true);
    setNotice(null);
    try {
      const reply = await interpret(phrase, { command: card.command, labels: card.labels }, card.command.module);
      if (reply.kind === "card") {
        setCard(reply.card);
        setVersion((count) => count + 1);
        setText("");
      }
    } catch (error) {
      fail(error);
    }
    setThinking(false);
  };

  const edit: Edit = (path, value, label, currency) => setCard((card) => editCard(card, path, value, label, currency));

  return (
    <section
      className="view inbox"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <header className="view-header">
        <h1>{t("inbox.editTitle")}</h1>
      </header>
      <input
        className="inbox-field"
        autoFocus
        aria-label={t("inbox.correction")}
        placeholder={t("inbox.correction")}
        value={text}
        readOnly={unanswered}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          // One interpretation at a time: a second one could finish first and be overwritten by the older.
          if (thinking) return;
          if (text.trim() && !unanswered) correct(text.trim());
          else save();
        }}
      />
      {thinking ? (
        <p role="status">{t("inbox.thinking")}</p>
      ) : (
        <CardView key={version} card={card} locked={unanswered} onEdit={edit} onSave={save} />
      )}
      {notice && (
        <p className="inbox-notice" role="alert">
          {notice === "invalid_payload"
            ? t("inbox.errors.invalid_payload", {
                field: invalid ? t(`homefund.fields.${invalid}`, { defaultValue: invalid }) : "—",
              })
            : t(`inbox.errors.${notice}`, { defaultValue: t("inbox.errors.failed") })}{" "}
          {/* RF-39: HomeFund didn't answer; Retry sends the same command. */}
          {notice === "unavailable" && (
            <Button className="inbox-button" pending={sending} onClick={save}>
              {t("inbox.retry")}
            </Button>
          )}
        </p>
      )}
      <div className="inbox-actions">
        <Button className="inbox-button button-primary" disabled={thinking} pending={sending} onClick={save}>
          {t("inbox.accept")}
        </Button>

        <button type="button" className="inbox-button" onClick={onClose}>
          {t("inbox.close")}
        </button>
      </div>
    </section>
  );
}
