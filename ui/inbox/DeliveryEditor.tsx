import { useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { interpret, type Card } from "../api/interpret";
import { confirm } from "../api/outbox";
import { CardView } from "../cards/CardView";

interface Props {
  card: Card;
  onClose: () => void;
}

// Edit (RF-12): the delivery's card, corrected by text or by hand like the bar's; Enter saves, Esc closes.
export function DeliveryEditor({ card: first, onClose }: Props) {
  const { t } = useTranslation();
  const [card, setCard] = useState(first);
  // Remounts the card on every correction, so its fields start from the new values.
  const [version, setVersion] = useState(0);
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const save = async () => {
    try {
      await confirm(card.command);
      onClose();
    } catch (error) {
      setNotice(errorCode(error));
    }
  };

  const correct = async (phrase: string) => {
    setThinking(true);
    setNotice(null);
    try {
      const reply = await interpret(phrase, card.command, card.command.module);
      if (reply.kind === "card") {
        setCard(reply.card);
        setVersion((count) => count + 1);
        setText("");
      }
    } catch (error) {
      setNotice(errorCode(error));
    }
    setThinking(false);
  };

  const edit = (name: string, value: unknown) =>
    setCard({
      command: { ...card.command, payload: { ...card.command.payload, [name]: value } },
      fields: card.fields.map((field) => (field.name === name ? { name, value } : field)),
    });

  return (
    <section
      className="inbox"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <input
        className="inbox-field"
        autoFocus
        aria-label={t("inbox.correction")}
        placeholder={t("inbox.correction")}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (text.trim()) correct(text.trim());
          else save();
        }}
      />
      {thinking ? (
        <p role="status">{t("inbox.thinking")}</p>
      ) : (
        <CardView key={version} card={card} onEdit={edit} onSave={save} />
      )}
      {notice && (
        <p className="inbox-notice" role="alert">
          {t(`inbox.errors.${notice}`, { defaultValue: t("inbox.errors.failed") })}
        </p>
      )}
      <div className="inbox-actions">
        <button type="button" className="inbox-button inbox-button-primary" onClick={save}>
          {t("inbox.accept")}
        </button>
        <button type="button" className="inbox-button" onClick={onClose}>
          {t("inbox.close")}
        </button>
      </div>
    </section>
  );
}
