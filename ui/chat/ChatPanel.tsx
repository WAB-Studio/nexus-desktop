import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import dismiss from "@fluentui/svg-icons/icons/dismiss_20_regular.svg?raw";
import { errorCode } from "../api/errors";
import { applyReview, openReview, sendReview, type OnText, type ReviewView } from "../api/review";
import { Markdown } from "../markdown/Markdown";
import { ViewBoundary } from "../window/ViewBoundary";
import { setChatOpen } from "./chatOpen";
import { ResizeEdge, savedWidth } from "./ResizeEdge";
import { ReviewBatch, ReviewResults } from "./ReviewBatch";
import "./chat.css";
import { Icon } from "../common/Icon";

/**
 * RF-61: a conversation with Claude beside the view: today the Inbox review. Esc closes it; if it breaks, it says so
 * with its Close button instead of taking the window down.
 */
export function ChatPanel() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A dialog on top takes its own Esc.
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")) {
        setChatOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <ViewBoundary fallback={<Panel />}>
      <Conversation />
    </ViewBoundary>
  );
}

/** The panel's frame: the edge that resizes it, the title, the progress when there is one, and Close. */
function Panel({ view, children }: { view?: ReviewView | null; children?: ReactNode }) {
  const { t } = useTranslation();
  const aside = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(savedWidth);
  const style = width === null ? undefined : ({ "--chat-width": `${width}px` } as CSSProperties);
  return (
    <aside ref={aside} className="chat" style={style} aria-labelledby="chat-title">
      <ResizeEdge panel={aside} width={width} onResize={setWidth} />
      <header className="chat-header">
        <div>
          <h2 id="chat-title">{t("review.title")}</h2>
          {view && view.total > 0 && (
            <p className="chat-progress" role="status">
              {t("review.progress", { done: view.done, total: view.total })}
            </p>
          )}
        </div>
        <button
          type="button"
          className="button button-small button-icon"
          aria-label={t("review.close")}
          title={t("review.close")}
          onClick={() => setChatOpen(false)}
        >
          <Icon svg={dismiss} />
        </button>
      </header>
      {children ?? (
        <p className="chat-log chat-error" role="alert">
          {t("review.errors.crashed")}
        </p>
      )}
    </aside>
  );
}

// What was being typed when the panel closed (leaving Home or the Inbox closes it); the core keeps the rest.
let keptDraft = "";

/** It opens where it was left; Claude's reply streams in; a batch is saved with its button or by saying yes. */
function Conversation() {
  const { t } = useTranslation();
  const [view, setView] = useState<ReviewView | null>(null);
  const [draft, setDraftState] = useState(keptDraft);
  const setDraft = (text: string) => {
    keptDraft = text;
    setDraftState(text);
  };
  // The message on its way and Claude's reply as it is written.
  const [sent, setSent] = useState<string | null>(null);
  const [writing, setWriting] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const run = (call: (onText: OnText) => Promise<ReviewView>, onDone?: () => void) => {
    setBusy(true);
    setError(null);
    setWriting("");
    call((piece) => setWriting((text) => text + piece))
      .then(
        (next) => {
          setView(next);
          onDone?.();
        },
        (e) => setError(errorCode(e)),
      )
      .finally(() => {
        setBusy(false);
        setSent(null);
        setWriting("");
      });
  };

  const open = () => run(openReview);
  useEffect(open, []);
  // A block body: WebView2's scrollIntoView returns a Promise, which React would take for the cleanup and crash on.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [view, sent, writing, busy]);

  const send = () => {
    const text = draft.trim();
    if (!text || busy) return;
    setSent(text);
    // RF-38: the text stays in the input until Claude has taken it.
    run(
      (onText) => sendReview(text, onText),
      () => setDraft(""),
    );
  };

  const messages = view?.messages ?? [];
  // The batch a yes would save is the last one shown.
  const lastBatch = messages.map((message) => Boolean(message.batch)).lastIndexOf(true);

  return (
    <Panel view={view}>
      <div className="chat-log" aria-live="polite">
        {messages.map((message, index) => (
          <div key={index} className={`chat-message chat-${message.role}`}>
            {message.role === "user" ? <p>{message.text}</p> : message.text && <Markdown text={message.text} />}
            {message.batch && <ReviewBatch items={message.batch} />}
            {message.results && <ReviewResults results={message.results} />}
            {index === lastBatch && view && view.pending > 0 && (
              <button type="button" className="button button-primary" disabled={busy} onClick={() => run(applyReview)}>
                {t("review.saveAll", { count: view.pending })}
              </button>
            )}
          </div>
        ))}
        {sent && (
          <div className="chat-message chat-user">
            <p>{sent}</p>
          </div>
        )}
        {busy && (
          <div className="chat-message chat-claude">
            {writing ? (
              <Markdown text={writing} />
            ) : (
              <p className="chat-thinking">{t(messages.length ? "review.thinking" : "review.investigating")}</p>
            )}
          </div>
        )}
        {error && (
          <p className="chat-error" role="alert">
            {t(`review.errors.${error}`, { defaultValue: t("review.errors.failed") })}{" "}
            {!view && (
              <button type="button" className="button button-small" onClick={open}>
                {t("review.retry")}
              </button>
            )}
          </p>
        )}
        <div ref={end} />
      </div>
      <form
        className="chat-input"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <textarea
          aria-label={t("review.input")}
          placeholder={t("review.placeholder")}
          rows={2}
          value={draft}
          disabled={!view}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey) return;
            event.preventDefault();
            send();
          }}
        />
        <button type="submit" className="button button-primary" disabled={busy || !draft.trim()}>
          {t("review.send")}
        </button>
      </form>
    </Panel>
  );
}
