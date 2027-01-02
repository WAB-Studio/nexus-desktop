import { useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { errorCode, errorDetail } from "../api/errors";
import { interpret, onClaudeStep, type BarReply, type Card, type Draft, type Exchange, type Step } from "../api/interpret";
import { MAX_PHRASE, type Attachment } from "../common/attachment";
import { confirm } from "../api/outbox";
import type { Edit } from "../cards/edit";
import { editCard, withGuesses } from "../cards/edit";
import { canSave } from "../cards/problems";
import { useAttachment } from "../common/useAttachment";
import type { SendError } from "./BarNotices";

// How long the sign-in line stays before the main window opens (RNF-05).
const NOTICE_MS = 2500;
// RF-03: how long "Saved to <app>" shows before the request ends, so a save is told apart from Esc.
const SAVED_MS = 700;
// While Claude thinks, the line switches between "Thinking…" and "This is taking a little longer…" this often.
const SLOW_MS = 30_000;

interface Options {
  input: RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  /** A plain save shown long enough: the floating bar hides, Home's field clears. */
  onDone: () => void;
  /** RNF-05: signed out, after the line saying so. */
  onSignIn?: () => void;
}

/**
 * One request to Claude, wherever it is typed (RF-01..RF-05, RF-49): the floating bar and Home's ask field share it,
 * so both show the same progress, card, choices and answer. RF-38: without internet or Claude it says which and keeps
 * the phrase. RF-39: Enter waits for the app; if it doesn't answer, the card stays with Retry and Cancel.
 */
export function useRequest({ input, onDone, onSignIn }: Options) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [asked, setAsked] = useState("");
  const [reply, setReply] = useState<BarReply | null>(null);
  // Remounts the card on every reply, so its fields start from the new values.
  const [replyCount, setReplyCount] = useState(0);
  const [thinking, setThinking] = useState(false);
  const [slow, setSlow] = useState(false);
  // RF-74: the tool Claude is calling now, shown instead of "Thinking…".
  const [step, setStep] = useState<Step | null>(null);
  // RF-05: an answer's text so far, while Claude writes it.
  const [streamed, setStreamed] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sendError, setSendError] = useState<SendError | null>(null);
  // A translated status line: signed out.
  const [info, setInfo] = useState<string | null>(null);
  // The module a card was just saved to, while it says so.
  const [saved, setSaved] = useState<string | null>(null);
  // A card on its way to its app: the outbox delivers it anyway, so Esc can't take it back.
  const [sending, setSending] = useState(false);
  // What the app flagged in what was just saved (RF-11): it stays on view so it can be read.
  const [warnings, setWarnings] = useState<string[]>([]);
  // RF-49: an image pasted or dropped, or a long pasted text, sent with the next new phrase.
  const attachments = useAttachment(setNotice);
  const { attachment, pasted } = attachments;
  const clearAttachments = () => {
    attachments.clear();
    attachments.clearPasted();
  };
  const timer = useRef<number | undefined>(undefined);
  // Esc or a newer phrase discards the reply still on its way.
  const request = useRef(0);
  // The card as Claude gave it, before a list that couldn't load emptied its guesses (R4-08).
  const arrived = useRef<Card | null>(null);
  // RF-70: the pasted text the card came from goes again with a correction, so its notes can still name its lines.
  const cardPasted = useRef<string | null>(null);

  useEffect(() => {
    setSlow(false);
    setStep(null);
    if (!thinking) return;
    const timer = window.setInterval(() => setSlow((was) => !was), SLOW_MS);
    const unlisten = onClaudeStep(setStep);
    return () => {
      window.clearInterval(timer);
      unlisten.then((stop) => stop());
    };
  }, [thinking]);

  const card = reply?.kind === "card" ? reply.card : null;

  const ask = async (
    phrase: string,
    current: Draft | null,
    module: string | null,
    previous: Exchange | null = null,
    asSecret = false,
    image: Attachment | null = null,
    pastedText: string | null = null,
  ) => {
    const id = ++request.current;
    setThinking(true);
    setStreamed(null);
    setNotice(null);
    setSendError(null);
    setInfo(null);
    setSaved(null);
    let next: BarReply;
    try {
      next = await interpret(phrase, current, module, previous, asSecret, (piece) => {
        if (id === request.current) setStreamed((text) => (text ?? "") + piece);
      }, image, pastedText);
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
    if (next.kind === "card") {
      arrived.current = next.card;
      cardPasted.current = pastedText;
    }
    // Picking one of the choices reads the attachments again.
    if (next.kind !== "choices") clearAttachments();
    setReply(next);
    setReplyCount((count) => count + 1);
    // An answer or the choices keep the phrase on view, selected: typing replaces it, a small edit fixes a typo.
    // A card takes only the phrase just answered: what the person typed meanwhile stays.
    if (next.kind === "card") setText((typed) => (typed.trim() === phrase ? "" : typed));
    else window.requestAnimationFrame(() => input.current?.select());
  };

  const cancel = () => {
    request.current++;
    window.clearTimeout(timer.current);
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

  // Back to an empty field.
  const reset = () => {
    cancel();
    setText("");
    clearAttachments();
  };

  // RNF-05: signed out, it says so and then the main window opens, which shows only the sign-in.
  // RF-38: no connection at all, or Claude itself isn't available.
  const failed = (error: unknown) => {
    const code = errorCode(error);
    if (code === "unavailable") return setNotice(navigator.onLine ? "unavailable" : "offline");
    if (code === "offline") return setNotice("offline");
    if (code !== "sign_in_required") return setNotice(code);
    setText("");
    setReply(null);
    setInfo(t("bar.signInFirst"));
    timer.current = window.setTimeout(() => {
      reset();
      onSignIn?.();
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
    // Esc or a new phrase while the app answers: its late answer must not end the request or show over the new one.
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
      if (flagged.length === 0) timer.current = window.setTimeout(onDone, SAVED_MS);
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
    // An attachment starts a new card: it never goes as a correction of the one shown.
    const fresh = attachment !== null || pasted !== null;
    const current = fresh ? null : card && { command: card.command, labels: card.labels };
    ask(phrase, current, null, previous, false, attachment, fresh ? pasted : current && cardPasted.current);
  };

  // RF-06: a dictated phrase goes into the field and on as a typed one, cut to `MAX_PHRASE`; true when it was cut.
  const dictated = (spoken: string) => {
    const phrase = spoken.slice(0, MAX_PHRASE);
    setText(phrase);
    sendPhrase(phrase);
    return spoken.length > MAX_PHRASE;
  };

  // RF-39: the app didn't answer, so it may already have applied the command under this id: a change now would be
  // dropped as a repeat. The card only allows Retry (Enter) or Cancel (Esc).
  const unanswered = card !== null && sendError?.code === "unavailable";

  const submit = () => {
    // One interpretation at a time: Enter again while thinking would only queue the same phrase behind it.
    if (thinking || sending) return;
    if (unanswered && card) return save(card);
    const phrase = text.trim();
    if (phrase || attachment || pasted) {
      sendPhrase(phrase);
    } else if (card) {
      save(card);
    }
  };

  // A Retry button goes away once pressed: the keyboard goes back to the field, so Enter saves the card that comes.
  const retry = (again: () => void) => {
    input.current?.focus();
    again();
  };

  const pick = (module: string) => {
    // The picked button goes away with the choices: the keyboard stays in the field (RNF-16).
    input.current?.focus();
    ask(asked, null, module, null, false, attachment, pasted);
  };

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

  // A phrase handed in from outside (RF-26: the word selected in another app): asked as if typed.
  const askFor = (phrase: string, module: string | null) => {
    setText("");
    setAsked(phrase);
    ask(phrase, null, module);
  };

  // Typing during "Saved" keeps it from ending.
  const hold = () => window.clearTimeout(timer.current);

  const saveAsSecret = () => ask(asked, card && { command: card.command, labels: card.labels }, "nodex", null, true);

  // After Enter the request is under way: it has a working card that a click outside never closes (RF-01).
  const started = thinking || sending || reply !== null || saved !== null || sendError !== null;

  return {
    text,
    setText,
    asked,
    reply,
    replyCount,
    card,
    thinking,
    slow,
    step,
    streamed,
    notice,
    sendError,
    info,
    saved,
    sending,
    warnings,
    started,
    unanswered,
    attachments,
    submit,
    dictated,
    askFor,
    cancel,
    back,
    reset,
    save,
    retry,
    pick,
    recover,
    edit,
    saveAsSecret,
    hold,
  };
}

export type Request = ReturnType<typeof useRequest>;
