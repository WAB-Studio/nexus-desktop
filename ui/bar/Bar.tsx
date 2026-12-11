import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  barFocusLeftNexus,
  fitBarTo,
  hideBar,
  onBarBlur,
  onBarShown,
  onPhrase,
  openMainWindow,
  reportBarState,
} from "../api/bar";
import { errorCode, errorDetail } from "../api/errors";
import { cancelInterpret, interpret, type Attachment, type BarReply, type Card, type Draft, type Exchange } from "../api/interpret";
import { confirm } from "../api/outbox";
import { onScreenShared } from "../api/screen";
import { CardView } from "../cards/CardView";
import { brandLogo } from "../window/icons";
import { Choices } from "../cards/Choices";
import type { Edit } from "../cards/Field";
import { editCard, withGuesses } from "../cards/edit";
import { canSave } from "../cards/problems";
import { maskSecrets } from "../cards/SecretField";
import { AnswerView, Streaming } from "./AnswerView";
import { Refused, SendFailed, type SendError } from "./BarNotices";
import { AttachmentThumb } from "./AttachmentThumb";
import { MicBadge, Saved, Thinking, Unavailable } from "./BarStates";
import { DictationLine } from "./DictationLine";
import { useAttachment } from "./useAttachment";
import { useDictation } from "./useDictation";
import { useWakeWord } from "./useWakeWord";
import "./Bar.css";

// How long the sign-in line stays before the main window opens (RNF-05).
const NOTICE_MS = 2500;
// RF-03: how long "Saved to <app>" shows before the bar closes, so a save is told apart from Esc.
const SAVED_MS = 700;
// RF-01, RF-03: hidden by a click outside, the bar comes back as it was for this long (a follow-up question keeps
// its context); later it starts empty. An unconfirmed card never comes back (R7-15): a phrase typed after reopening
// would silently rewrite it as a correction.
const KEEP_MS = 2 * 60_000;
// The longest phrase the bar takes; the core refuses longer ones too. The counter shows from `COUNT_FROM`.
const MAX_PHRASE = 4000;
const COUNT_FROM = 3500;
// RF-01, RF-03, RF-04: phrase → interpret → card, choices or answer; Enter saves, Esc cancels.
// RF-38: without internet or Claude the bar says which, keeps the phrase and saves nothing.
// RF-39: Enter waits for the app; if it doesn't answer, the card stays with Retry and Cancel.
// RF-06: a dictated phrase takes the same path as a typed one.
export function Bar() {
  const { t } = useTranslation();
  const moduleName = (module: string) => t(`${module}.name`, { defaultValue: module });
  const [text, setText] = useState("");
  // A paste or a dictation was cut to `MAX_PHRASE`.
  const [cut, setCut] = useState(false);
  const [asked, setAsked] = useState("");
  const [reply, setReply] = useState<BarReply | null>(null);
  // Remounts the card on every reply, so its fields start from the new values.
  const [replyCount, setReplyCount] = useState(0);
  const [thinking, setThinking] = useState(false);
  // RF-05: an answer's text so far, while Claude writes it.
  const [streamed, setStreamed] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sendError, setSendError] = useState<SendError | null>(null);
  // A translated status line: signed out.
  const [info, setInfo] = useState<string | null>(null);
  // The module a card was just saved to, while the bar says so.
  const [saved, setSaved] = useState<string | null>(null);
  // A card on its way to its app: the outbox delivers it anyway, so Esc can't take it back.
  const [sending, setSending] = useState(false);
  // What the app flagged in what was just saved (RF-11): the bar stays open so it can be read.
  const [warnings, setWarnings] = useState<string[]>([]);
  // RF-49: an image pasted or dropped, sent with the next new phrase.
  const { attachment, clear: clearAttachment, onPaste, onDragOver, onDrop } = useAttachment(setNotice);
  const hideTimer = useRef<number | undefined>(undefined);
  const forgetTimer = useRef<number | undefined>(undefined);
  // Esc or a newer phrase discards the reply still on its way.
  const request = useRef(0);
  const root = useRef<HTMLElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // The card as Claude gave it, before a list that couldn't load emptied its guesses (R4-08).
  const arrived = useRef<Card | null>(null);
  // False while hidden by a click outside: a card arriving then is dropped, its phrase stays in the input.
  const shown = useRef(true);
  // RF-05: an answer being written or on view keeps the bar open on a click outside.
  const answering = useRef(false);
  answering.current = streamed !== null || reply?.kind === "answer";

  useEffect(() => fitBarTo(root.current!), []);
  // Shown again (the shortcut, even on a bar already open): the keyboard goes to the input, whatever had it, and what
  // was typed stays.
  useEffect(() => {
    const focus = () => {
      shown.current = true;
      window.clearTimeout(forgetTimer.current);
      input.current?.focus();
    };
    window.addEventListener("focus", focus);
    const stop = onBarShown(focus);
    return () => {
      window.removeEventListener("focus", focus);
      stop.then((unlisten) => unlisten());
      // A close still pending must not hide the bar once it's gone.
      window.clearTimeout(hideTimer.current);
      window.clearTimeout(forgetTimer.current);
    };
  }, []);

  // RF-57: the screen Claude looked at for this request, shown like a pasted image.
  const [screen, setScreen] = useState<Attachment | null>(null);
  useEffect(() => {
    const unlisten = onScreenShared(setScreen);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  const card = reply?.kind === "card" ? reply.card : null;

  const ask = async (
    phrase: string,
    current: Draft | null,
    module: string | null,
    previous: Exchange | null = null,
    asSecret = false,
    image: Attachment | null = null,
  ) => {
    const id = ++request.current;
    setThinking(true);
    setScreen(null);
    setStreamed(null);
    setNotice(null);
    setSendError(null);
    setInfo(null);
    setSaved(null);
    let next: BarReply;
    try {
      next = await interpret(phrase, current, module, previous, asSecret, (piece) => {
        if (id === request.current) setStreamed((text) => (text ?? "") + piece);
      }, image);
    } catch (error) {
      if (id === request.current) {
        setThinking(false);
        setStreamed(null);
        // The phrase stays in the input to try again (a selected word or a dictation too).
        setText((typed) => typed || phrase);
        failed(error);
      }
      return;
    }
    if (id !== request.current) return;
    setThinking(false);
    setStreamed(null);
    if (next.kind === "card" && !shown.current) return;
    if (next.kind === "card") arrived.current = next.card;
    // Picking one of the choices reads the image again.
    if (next.kind !== "choices") clearAttachment();
    setReply(next);
    setReplyCount((count) => count + 1);
    // An answer or the choices keep the phrase on view, selected: typing replaces it, a small edit fixes a typo.
    // A card takes only the phrase just answered: what the person typed meanwhile stays.
    if (next.kind === "card") setText((typed) => (typed.trim() === phrase ? "" : typed));
    else window.requestAnimationFrame(() => input.current?.select());
  };

  // RF-01: like a launcher, a click outside (the main window too) or Alt+Tab hides it, keeping what it shows for
  // `KEEP_MS`. The meeting prompt taking the focus leaves it open.
  useEffect(() => {
    const stop = onBarBlur(() =>
      barFocusLeftNexus().then((left) => {
        if (!left || answering.current) return;
        shown.current = false;
        setReply((reply) => (reply?.kind === "card" ? null : reply));
        setSendError(null);
        window.clearTimeout(forgetTimer.current);
        forgetTimer.current = window.setTimeout(() => {
          cancel();
          setText("");
          clearAttachment();
        }, KEEP_MS);
        hideBar();
      }, () => {}),
    );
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
    setStreamed(null);
    setNotice(null);
    setSendError(null);
    setInfo(null);
    setSaved(null);
  };

  // Esc or Cancel with something on screen: back to the phrase.
  const back = () => {
    cancel();
    input.current?.focus();
  };

  const close = () => {
    cancel();
    setText("");
    clearAttachment();
    hideBar();
  };

  // RNF-05: signed out, the bar says so and then opens the main window, which shows only the sign-in.
  // RF-38: no connection at all, or Claude itself isn't available.
  const failed = (error: unknown) => {
    const code = errorCode(error);
    if (code === "unavailable") return setNotice(navigator.onLine ? "unavailable" : "offline");
    if (code === "offline") return setNotice("offline");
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
  const save = async (card: Card) => {
    // Esc or a new phrase while the core checks the card: nothing is sent.
    if (sending) return;
    const id = request.current;
    if ((await canSave(card)) && id === request.current) deliver(card);
  };
  const deliver = async (card: Card) => {
    // Esc or a new phrase while the app answers: its late answer must not close the bar or show over the new one.
    const id = ++request.current;
    setNotice(null);
    setSendError(null);
    setSending(true);
    try {
      const flagged = (await confirm(card.command, card.labels)) ?? [];
      setSending(false);
      if (id !== request.current) return;
      setReply(null);
      setText("");
      setSaved(card.command.module);
      setWarnings(flagged);
      if (flagged.length === 0) hideTimer.current = window.setTimeout(close, SAVED_MS);
    } catch (error) {
      setSending(false);
      if (id !== request.current) return;
      const code = errorCode(error);
      const detail = errorDetail(error);
      if (code === "unavailable") setSendError({ code });
      else if (code === "failed" && detail) setSendError({ code, detail });
      else setNotice(code);
    }
  };

  const sendPhrase = (phrase: string) => {
    // RF-03: a phrase after a text answer follows up on it ("yes, with Test card").
    const previous = reply?.kind === "answer" ? { phrase: asked, answer: reply.text } : null;
    setAsked(phrase);
    // An image starts a new card: it never goes as a correction of the one shown.
    const current = attachment ? null : card && { command: card.command, labels: card.labels };
    ask(phrase, current, null, previous, false, attachment);
  };

  // RF-39: the app didn't answer, so it may already have applied the command under this id: a change now would be
  // dropped as a repeat. The card only allows Retry (Enter) or Cancel (Esc).
  const unanswered = card !== null && sendError?.code === "unavailable";

  const submit = () => {
    // One interpretation at a time: Enter again while thinking would only queue the same phrase behind it.
    if (thinking || sending) return;
    if (unanswered && card) return save(card);
    const phrase = text.trim();
    if (phrase || attachment) {
      sendPhrase(phrase);
    } else if (card) {
      save(card);
    }
  };

  // A Retry button goes away once pressed: the keyboard goes back to the bar, so Enter saves the card that comes.
  const retry = (again: () => void) => {
    input.current?.focus();
    again();
  };

  const pick = (module: string) => {
    // The picked button goes away with the choices: the keyboard stays in the bar (RNF-16).
    input.current?.focus();
    ask(asked, null, module, null, false, attachment);
  };

  const [dictation, dismissDictation] = useDictation((spoken) => {
    const phrase = spoken.slice(0, MAX_PHRASE);
    setCut(spoken.length > MAX_PHRASE);
    setText(phrase);
    sendPhrase(phrase);
  });
  const wake = useWakeWord(dictation);

  // R4-08: the app answers again: the last card, with what the phrase gave, is read again against its lists, so
  // "en efectivo" finds the cash account and the notes from while it was down go.
  const recover = () => {
    if (card && arrived.current && !unanswered) ask(asked, withGuesses(card, arrived.current), card.command.module);
  };

  const edit: Edit = (path, value, label, currency) => {
    setSendError(null);
    // From the latest card: two fields can change in the same tick (two lists that failed to load).
    setReply((reply) =>
      reply?.kind === "card" ? { kind: "card", card: editCard(reply.card, path, value, label, currency) } : reply,
    );
  };

  // RNF-07: what the bar shows, for the test MCP.
  const streaming = streamed !== null;
  useEffect(() => {
    // RNF-11: the text being written never leaves the bar.
    if (streaming) reportBarState({ state: "answering" });
    else if (thinking) reportBarState({ state: "thinking" });
    else if (saved) reportBarState({ state: "saved", module: saved });
    else if (sendError) reportBarState({ state: "error", ...sendError });
    else if (notice) reportBarState({ state: "error", code: notice });
    else if (card) reportBarState({ state: "card", ...maskSecrets(card) });
    else if (reply?.kind === "answer") reportBarState({ state: "answer", text: reply.text, sources: reply.sources });
    else if (reply?.kind === "choices") reportBarState({ state: "choices", modules: reply.modules });
    else reportBarState({ state: "idle" });
  }, [thinking, streaming, reply, notice, sendError, saved]);

  // Esc works wherever the focus is, also on the page itself after a button it was on went away (R4-09).
  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  keys.current = (event: KeyboardEvent) => {
    // Alt+Space is Windows' window menu: never over the bar.
    if (event.altKey && event.key === " ") return event.preventDefault();
    // RF-04: a choice's number picks it while the phrase is untouched (all selected) or empty; typing goes on as usual.
    const choice = reply?.kind === "choices" && !thinking ? reply.modules[Number(event.key) - 1] : undefined;
    const box = input.current;
    if (choice && !event.ctrlKey && !event.altKey && box && box.selectionStart === 0 && box.selectionEnd === text.length) {
      event.preventDefault();
      return pick(choice);
    }
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (sending) return;
    // RF-05: Esc stops an answer still being written, too.
    if (thinking) cancelInterpret().catch(() => {});
    if (reply || thinking || notice || sendError || info) back();
    else close();
  };

  return (
    <main className="bar" ref={root} onDragOver={onDragOver} onDrop={onDrop}>
      <div className="bar-ask">
        {dictation.state === "recording" ? <MicBadge /> : <img className="bar-brand" src={brandLogo} alt="" />}
        {/* One line that grows with a long phrase instead of scrolling it out of sight; Enter still sends it. */}
        <textarea
          ref={input}
          rows={1}
          className="bar-input"
          autoFocus
          aria-label={t(card ? "bar.correction" : "bar.input")}
          placeholder={t(card ? "bar.correction" : "bar.input")}
          // Phrases mix Spanish and English: the dictionary's red marks only distract.
          spellCheck={false}
          value={text}
          readOnly={unanswered}
          onPaste={onPaste}
          onChange={(event) => {
            window.clearTimeout(hideTimer.current);
            // A pasted line break would only split the phrase.
            const value = event.target.value.replace(/\r?\n/g, " ");
            setCut(value.length > MAX_PHRASE);
            setText(value.slice(0, MAX_PHRASE));
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              submit();
            }
          }}
        />
        <kbd className="bar-esc">{t("bar.esc")}</kbd>
      </div>
      {attachment && <AttachmentThumb attachment={attachment} onRemove={clearAttachment} />}
      {screen && <AttachmentThumb attachment={screen} onRemove={() => setScreen(null)} />}
      {saved && <Saved module={saved} />}
      {saved && warnings.length > 0 && (
        <p className="bar-line bar-warning" role="alert">
          {t("bar.warnings", { module: moduleName(saved), warnings: warnings.join(" ") })}
        </p>
      )}
      {text.length >= COUNT_FROM && (
        <p className="bar-line" aria-live="polite">
          {t(cut ? "bar.tooLong" : "bar.count", { count: text.length, max: MAX_PHRASE })}
        </p>
      )}
      {info && (
        <p className="bar-line" role="status">
          {info}
        </p>
      )}
      {wake.heard && (
        <p className="bar-line bar-heard" role="status">
          {t("dictation.heard")}
        </p>
      )}
      <DictationLine dictation={dictation} handsFree={wake.handsFree} onDismiss={dismissDictation} />
      {thinking && (streamed === null ? <Thinking /> : <Streaming text={streamed} />)}
      {!thinking && card && (
        <CardView key={replyCount} card={card} onEdit={edit} onSave={() => save(card)} onRecovered={recover} onCancel={back} locked={unanswered} saving={sending} />
      )}
      {sending && card && (
        <p className="bar-line" role="status">
          {t("bar.sending", { module: moduleName(card.command.module) })}
        </p>
      )}
      {!thinking && card && sendError && (
        <SendFailed error={sendError} module={card.command.module} onRetry={() => retry(() => save(card))} onCancel={back} />
      )}
      {!thinking && reply?.kind === "choices" && (
        <Choices modules={reply.modules} onPick={pick} />
      )}
      {/* RNF-16: a region that is always there, so a screen reader reads the answer as it arrives. */}
      <div className="bar-live" aria-live="polite">
        {!thinking && reply?.kind === "answer" && (
          <AnswerView
            text={reply.text}
            sources={reply.sources}
            onOpen={(module) => {
              openMainWindow(module).catch(() => {});
              hideBar();
            }}
          />
        )}
      </div>
      {(notice === "offline" || notice === "unavailable") && <Unavailable code={notice} onRetry={() => retry(submit)} />}
      {notice && notice !== "offline" && notice !== "unavailable" && (
        <Refused
          code={notice}
          onSaveAsSecret={() => ask(asked, card && { command: card.command, labels: card.labels }, "nodex", null, true)}
        />
      )}
    </main>
  );
}
