import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { fitBarTo, hideBar, onPhrase } from "../api/bar";
import { errorCode } from "../api/errors";
import { interpret, type BarReply, type Command } from "../api/interpret";
import { confirm } from "../api/outbox";
import { CardView } from "../cards/CardView";
import { Choices } from "../cards/Choices";
import "./Bar.css";

// RF-01, RF-03, RF-04: phrase → interpret → card, choices or answer; Enter saves, Esc cancels.
export function Bar() {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [asked, setAsked] = useState("");
  const [reply, setReply] = useState<BarReply | null>(null);
  // Remounts the card on every reply, so its fields start from the new values.
  const [replyCount, setReplyCount] = useState(0);
  const [thinking, setThinking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Esc or a newer phrase discards the reply still on its way.
  const request = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => fitBarTo(root.current!), []);
  useEffect(() => {
    const focus = () => input.current?.focus();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, []);

  const card = reply?.kind === "card" ? reply.card : null;

  const ask = async (phrase: string, current: Command | null, module: string | null) => {
    const id = ++request.current;
    setThinking(true);
    setNotice(null);
    let next: BarReply;
    try {
      next = await interpret(phrase, current, module);
    } catch (error) {
      if (id === request.current) {
        setThinking(false);
        setNotice(errorCode(error));
      }
      return;
    }
    if (id !== request.current) return;
    setThinking(false);
    setReply(next);
    setReplyCount((count) => count + 1);
    setText("");
  };

  // RF-26: the word selected in another app arrives as a phrase for its module.
  useEffect(() => {
    const stop = onPhrase((phrase, module) => {
      setText("");
      setAsked(phrase);
      ask(phrase, null, module);
    });
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  const cancel = () => {
    request.current++;
    setReply(null);
    setThinking(false);
    setNotice(null);
  };

  const close = () => {
    cancel();
    setText("");
    hideBar();
  };

  const save = async (command: Command) => {
    try {
      await confirm(command);
      close();
    } catch (error) {
      setNotice(errorCode(error));
    }
  };

  const submit = () => {
    const phrase = text.trim();
    if (phrase) {
      setAsked(phrase);
      ask(phrase, card?.command ?? null, null);
    } else if (card) {
      save(card.command);
    }
  };

  const edit = (name: string, value: unknown) => {
    if (!card) return;
    const command = { ...card.command, payload: { ...card.command.payload, [name]: value } };
    const fields = card.fields.map((field) => (field.name === name ? { name, value } : field));
    setReply({ kind: "card", card: { command, fields } });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (reply || thinking || notice) {
      cancel();
      input.current?.focus();
    } else {
      close();
    }
  };

  return (
    <div className="bar" ref={root} onKeyDown={onKeyDown}>
      <input
        ref={input}
        className="bar-input"
        autoFocus
        aria-label={t("bar.input")}
        placeholder={t(card ? "bar.correction" : "bar.input")}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          }
        }}
      />
      {thinking && (
        <p className="bar-line" role="status">
          {t("bar.thinking")}
        </p>
      )}
      {!thinking && card && (
        <CardView key={replyCount} card={card} onEdit={edit} onSave={() => save(card.command)} />
      )}
      {!thinking && reply?.kind === "choices" && (
        <Choices modules={reply.modules} onPick={(module) => ask(asked, null, module)} />
      )}
      {!thinking && reply?.kind === "answer" && <p className="bar-answer">{reply.text}</p>}
      {notice && (
        <p className="bar-line bar-notice" role="alert">
          {/* A module's refusal comes with its own i18n key as the code (e.g. `nodex.errors.secret`). */}
          {t([`bar.errors.${notice}`, notice, "bar.errors.failed"])}
        </p>
      )}
    </div>
  );
}
