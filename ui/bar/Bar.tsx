import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { fitBarTo, hideBar, onBarBlur, onPhrase, openMainWindow } from "../api/bar";
import { errorCode } from "../api/errors";
import {
  interpret,
  nextQueued,
  type BarReply,
  type Command,
  type Draft,
  type Exchange,
  type QueuedPhrase,
} from "../api/interpret";
import { confirm, discardPending } from "../api/outbox";
import { CardView } from "../cards/CardView";
import { Choices } from "../cards/Choices";
import type { Edit } from "../cards/Field";
import { editCard } from "../cards/edit";
import { useDictation } from "./useDictation";
import "./Bar.css";

// How long a "saved for later" line stays before the bar hides itself (RF-38, RF-39).
const NOTICE_MS = 2500;

// RF-01, RF-03, RF-04: phrase → interpret → card, choices or answer; Enter saves, Esc cancels.
// RF-38: when the bar opens empty it shows the next card interpreted from the queue.
// RF-06: a dictated phrase takes the same path as a typed one.
export function Bar() {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [asked, setAsked] = useState("");
  const [reply, setReply] = useState<BarReply | null>(null);
  // Remounts the card on every reply, so its fields start from the new values.
  const [replyCount, setReplyCount] = useState(0);
  const [thinking, setThinking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // A translated status line: queued phrase or command, or where a queued card came from.
  const [info, setInfo] = useState<string | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  // Esc or a newer phrase discards the reply still on its way.
  const request = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // RF-38: the queued text on screen; it leaves the queue only once its card is saved or dismissed.
  const queued = useRef<number | null>(null);

  const idle = !text && !reply && !thinking && !notice && !info;
  useEffect(() => fitBarTo(root.current!), []);
  useEffect(() => {
    const focus = () => {
      input.current?.focus();
      if (idle) nextQueued().then(showQueued, failed);
    };
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  });

  const card = reply?.kind === "card" ? reply.card : null;

  const ask = async (phrase: string, current: Draft | null, module: string | null, previous: Exchange | null = null) => {
    const id = ++request.current;
    setThinking(true);
    setNotice(null);
    setInfo(null);
    let next: BarReply;
    try {
      next = await interpret(phrase, current, module, previous);
    } catch (error) {
      if (id === request.current) {
        setThinking(false);
        failed(error);
      }
      return;
    }
    if (id !== request.current) return;
    setThinking(false);
    if (next.kind === "queued") {
      // Queued again as the new text.
      settleQueued();
      setText("");
      closeSoon(t("bar.queue.phrase"));
      return;
    }
    setReply(next);
    setReplyCount((count) => count + 1);
    setText("");
  };

  // RF-01: like a launcher, a click outside or Alt+Tab closes it as Esc does.
  useEffect(() => {
    const stop = onBarBlur(close);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  // RF-26: the word selected in another app arrives as a phrase for its module; RF-38: a retried queued text.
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
    window.clearTimeout(hideTimer.current);
    setReply(null);
    setThinking(false);
    setNotice(null);
    setInfo(null);
  };

  // A bar closed by a click outside keeps it queued, so it shows again next time.
  const close = () => {
    queued.current = null;
    cancel();
    setText("");
    hideBar();
  };

  // RNF-05: signed out, the bar says so and then opens the main window, which shows only the sign-in.
  const failed = (error: unknown) => {
    const code = errorCode(error);
    if (code !== "sign_in_required") return setNotice(code);
    setText("");
    setReply(null);
    setInfo(t("bar.signInFirst"));
    hideTimer.current = window.setTimeout(() => {
      close();
      openMainWindow().catch(() => {});
    }, NOTICE_MS);
  };

  const closeSoon = (line: string) => {
    setReply(null);
    setInfo(line);
    hideTimer.current = window.setTimeout(close, NOTICE_MS);
  };

  const settleQueued = () => {
    if (queued.current !== null) discardPending({ text: queued.current }).catch(() => {});
    queued.current = null;
  };

  const save = async (command: Command) => {
    try {
      const delivery = await confirm(command);
      settleQueued();
      if (delivery === "queued") {
        const module = t(`${command.module}.name`, { defaultValue: command.module });
        closeSoon(t("bar.queue.command", { module }));
      } else {
        close();
      }
    } catch (error) {
      setNotice(errorCode(error));
    }
  };

  // From here it is like a phrase just typed; its text stays queued until the card is saved or dismissed.
  const showQueued = (phrase: QueuedPhrase | null) => {
    if (!phrase) return;
    queued.current = phrase.id;
    setAsked(phrase.text);
    if (!phrase.reply) {
      setText(phrase.text);
      setNotice("interpreter_failed");
      return;
    }
    setInfo(t("bar.queue.from", { text: phrase.text }));
    setReply(phrase.reply);
    setReplyCount((count) => count + 1);
  };

  const send = (phrase: string) => {
    // RF-03: a phrase after a text answer follows up on it ("yes, with Test card").
    const previous = reply?.kind === "answer" ? { phrase: asked, answer: reply.text } : null;
    setAsked(phrase);
    ask(phrase, card && { command: card.command, labels: card.labels }, null, previous);
  };

  const submit = () => {
    const phrase = text.trim();
    if (phrase) {
      send(phrase);
    } else if (card) {
      save(card.command);
    }
  };

  const dictation = useDictation((spoken) => {
    setText(spoken);
    send(spoken);
  });

  const edit: Edit = (path, value, label) => {
    if (card) setReply({ kind: "card", card: editCard(card, path, value, label) });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (reply || thinking || notice || info) {
      settleQueued();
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
        onChange={(event) => {
          window.clearTimeout(hideTimer.current);
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          }
        }}
      />
      {info && (
        <p className="bar-line" role="status">
          {info}
        </p>
      )}
      {dictation.state === "failed" ? (
        <p className="bar-line bar-notice" role="alert">
          {t(`dictation.errors.${dictation.error.code}`, { defaultValue: t("bar.errors.failed") })}
        </p>
      ) : (
        dictation.state !== "idle" &&
        dictation.state !== "text" && (
          <p className={`bar-line bar-${dictation.state}`} role="status">
            {t(`dictation.${dictation.state}`, {
              percent: dictation.state === "downloading" ? dictation.percent : 0,
            })}
          </p>
        )
      )}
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
