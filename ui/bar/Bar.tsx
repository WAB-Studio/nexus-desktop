import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { fitBarTo, hideBar, onBarBlur, onPhrase, openMainWindow } from "../api/bar";
import { errorCode, errorDetail } from "../api/errors";
import { interpret, type BarReply, type Command, type Draft, type Exchange } from "../api/interpret";
import { confirm } from "../api/outbox";
import { CardView } from "../cards/CardView";
import { Choices } from "../cards/Choices";
import type { Edit } from "../cards/Field";
import { editCard } from "../cards/edit";
import { useDictation } from "./useDictation";
import "./Bar.css";

// How long the sign-in line stays before the main window opens (RNF-05).
const NOTICE_MS = 2500;

// Why the card's app didn't take it (RF-39); the card stays open.
type SendError = { code: "unavailable" } | { code: "failed"; detail: string };

// RF-01, RF-03, RF-04: phrase → interpret → card, choices or answer; Enter saves, Esc cancels.
// RF-38: without internet or Claude the bar says which, keeps the phrase and saves nothing.
// RF-39: Enter waits for the app; if it doesn't answer, the card stays with Retry and Cancel.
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
  const [sendError, setSendError] = useState<SendError | null>(null);
  // A translated status line: signed out.
  const [info, setInfo] = useState<string | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);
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
  const moduleName = (module: string) => t(`${module}.name`, { defaultValue: module });

  const ask = async (phrase: string, current: Draft | null, module: string | null, previous: Exchange | null = null) => {
    const id = ++request.current;
    setThinking(true);
    setNotice(null);
    setSendError(null);
    setInfo(null);
    let next: BarReply;
    try {
      next = await interpret(phrase, current, module, previous);
    } catch (error) {
      if (id === request.current) {
        setThinking(false);
        // The phrase stays in the input to try again (a selected word or a dictation too).
        setText((typed) => typed || phrase);
        failed(error);
      }
      return;
    }
    if (id !== request.current) return;
    setThinking(false);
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
    window.clearTimeout(hideTimer.current);
    setReply(null);
    setThinking(false);
    setNotice(null);
    setSendError(null);
    setInfo(null);
  };

  const close = () => {
    cancel();
    setText("");
    hideBar();
  };

  // RNF-05: signed out, the bar says so and then opens the main window, which shows only the sign-in.
  // RF-38: no connection at all, or Claude itself isn't available.
  const failed = (error: unknown) => {
    const code = errorCode(error);
    if (code === "unavailable") return setNotice(navigator.onLine ? "unavailable" : "offline");
    if (code !== "sign_in_required") return setNotice(code);
    setText("");
    setReply(null);
    setInfo(t("bar.signInFirst"));
    hideTimer.current = window.setTimeout(() => {
      close();
      openMainWindow().catch(() => {});
    }, NOTICE_MS);
  };

  // Enter and Retry send the same command (same id), so the app never applies it twice.
  const save = async (command: Command) => {
    setNotice(null);
    setSendError(null);
    try {
      await confirm(command);
      close();
    } catch (error) {
      const code = errorCode(error);
      const detail = errorDetail(error);
      if (code === "unavailable") setSendError({ code });
      else if (code === "failed" && detail) setSendError({ code, detail });
      else setNotice(code);
    }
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
    setSendError(null);
    if (card) setReply({ kind: "card", card: editCard(card, path, value, label) });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (reply || thinking || notice || sendError || info) {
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
      {!thinking && card && sendError && (
        <div className="bar-line bar-notice bar-send" role="alert">
          <span>
            {sendError.code === "unavailable"
              ? t("bar.send.unavailable", { module: moduleName(card.command.module) })
              : t("bar.send.failed", { module: moduleName(card.command.module), detail: sendError.detail })}
          </span>
          {sendError.code === "unavailable" && (
            <>
              <button type="button" className="bar-button" onClick={() => save(card.command)}>
                {t("bar.send.retry")}
              </button>
              <button type="button" className="bar-button" onClick={cancel}>
                {t("bar.send.cancel")}
              </button>
            </>
          )}
        </div>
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
