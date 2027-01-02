import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import dismiss from "@fluentui/svg-icons/icons/dismiss_20_regular.svg?raw";
import {
  barFocusLeftNexus,
  fitBarTo,
  hideBar,
  logBarKept,
  onBarBlur,
  onBarShown,
  onPhrase,
  openMainWindow,
  reportBarState,
  showBarResult,
} from "../api/bar";
import { cancelInterpret } from "../api/interpret";
import { MAX_PHRASE, type Attachment } from "../common/attachment";
import { onScreenShared } from "../api/screen";
import { AttachmentTile } from "../common/AttachmentTile";
import { brandLogo } from "../window/icons";
import { maskSecrets } from "../cards/SecretField";
import { MicBadge } from "./BarStates";
import { DictationLine } from "./DictationLine";
import { RequestBody } from "./RequestBody";
import { useRequest } from "./useRequest";
import { useDictation } from "./useDictation";
import { useWakeWord } from "./useWakeWord";
import "./Bar.css";
import { Icon } from "../common/Icon";

// RF-01, RF-03: hidden while idle (a click outside) or closed with a result on view, the bar comes back as it was for
// this long (a follow-up question keeps its context); later it starts empty.
const KEEP_MS = 2 * 60_000;
// The phrase counter shows from here.
const COUNT_FROM = 3500;

// The floating bar (RF-01): the shortcut's window over any app. Before Enter a click outside hides it; after Enter it
// is a working card that only its Close button or Esc takes away, and that can be dragged by its header.
// RF-06: a dictated phrase takes the same path as a typed one.
export function Bar() {
  const { t } = useTranslation();
  const root = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // RF-56: the request under way comes from "Hey Nexus", not from typing; it ends with that request.
  const fromWake = useRef(false);
  const forgetTimer = useRef<number | undefined>(undefined);
  // A paste or a dictation was cut to `MAX_PHRASE`.
  const [cut, setCut] = useState(false);
  // Closed with Claude or the app still working: the result brings the card back.
  const [waiting, setWaiting] = useState(false);
  const r = useRequest({
    input,
    onDone: () => close("saved"),
    onSignIn: () => {
      hideBar("sign_in");
      openMainWindow().catch(() => {});
    },
  });
  const { attachment, clear: clearAttachment, pasted, clearPasted, onPaste, onDragOver, onDrop } = r.attachments;
  const started = useRef(false);
  started.current = r.started;
  // RF-06: a dictation is listening or transcribing, and whether the bar lost the focus meanwhile.
  const dictating = useRef(false);
  const blurredWhileDictating = useRef(false);

  const close = (why: string) => {
    r.reset();
    hideBar(why);
  };

  useEffect(() => fitBarTo(root.current!, body.current!, content.current!), []);
  // Shown again (the shortcut, even on a bar already open): the keyboard goes to the input, whatever had it, and what
  // was typed stays.
  useEffect(() => {
    const focus = () => {
      blurredWhileDictating.current = false;
      window.clearTimeout(forgetTimer.current);
      setWaiting(false);
      input.current?.focus();
    };
    window.addEventListener("focus", focus);
    const stop = onBarShown(focus);
    return () => {
      window.removeEventListener("focus", focus);
      stop.then((unlisten) => unlisten());
      window.clearTimeout(forgetTimer.current);
      r.hold();
    };
  }, []);

  const forgetLater = () => {
    window.clearTimeout(forgetTimer.current);
    forgetTimer.current = window.setTimeout(() => r.reset(), KEEP_MS);
  };

  // RF-57: the screen Claude looked at for this request, shown like a pasted image.
  const [screen, setScreen] = useState<Attachment | null>(null);
  useEffect(() => {
    if (r.thinking) setScreen(null);
  }, [r.thinking]);
  useEffect(() => {
    const unlisten = onScreenShared(setScreen);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  // RF-01: like a launcher, a click outside (the main window too) or Alt+Tab hides the bar before Enter, keeping what
  // was typed for `KEEP_MS`. After Enter it stays: a stray click must never take the request away. The meeting
  // prompt taking the focus leaves it open. RF-06: so does anything taking it during a dictation (a game over which
  // "Hey Nexus" opened the bar): only Esc or × ends one.
  useEffect(() => {
    const stop = onBarBlur(() =>
      barFocusLeftNexus().then((left) => {
        if (!left) return;
        if (dictating.current) {
          blurredWhileDictating.current = true;
          return logBarKept("blur_dictating");
        }
        if (started.current) return logBarKept("blur_request_under_way");
        forgetLater();
        hideBar("blur");
      }, () => {}),
    );
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  // Close hides the card and never cancels: Claude and the app go on, and what they give comes back on screen
  // (a plain save only goes to the History). R7-15: an unconfirmed card doesn't come back on the shortcut, its phrase
  // does, so a later phrase is never read as a correction of it.
  const closeCard = () => {
    // RF-56: closed while Claude reads what "Hey Nexus" dictated, maybe someone else's words after a false detection:
    // the request is dropped and nothing comes back on screen.
    if (fromWake.current && r.thinking) {
      fromWake.current = false;
      cancelInterpret().catch(() => {});
      forgetLater();
      hideBar("close_button_wake");
      return;
    }
    if (r.thinking || r.sending) {
      setWaiting(true);
    } else {
      if (r.card) {
        r.cancel();
        r.setText((typed) => typed || r.asked);
      }
      forgetLater();
    }
    hideBar("close_button");
  };

  const wasThinking = useRef(false);
  useEffect(() => {
    if (wasThinking.current && !r.thinking) fromWake.current = false;
    wasThinking.current = r.thinking;
  }, [r.thinking]);

  const outcome = r.reply !== null || r.notice !== null || r.sendError !== null || r.warnings.length > 0;
  useEffect(() => {
    if (!waiting || r.thinking || r.sending) return;
    setWaiting(false);
    if (outcome) showBarResult().catch(() => {});
  }, [waiting, r.thinking, r.sending]);

  // RF-26: the word selected in another app arrives as a phrase for its module.
  useEffect(() => {
    const stop = onPhrase(r.askFor);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  const [dictation, dismissDictation] = useDictation(
    "bar",
    (spoken) => {
      // With its text the request goes on as a typed one, blurred or not.
      blurredWhileDictating.current = false;
      setCut(r.dictated(spoken));
    },
    // RF-06: the words show in the input while they are said.
    (heard) => r.setText(heard.slice(0, MAX_PHRASE)),
  );
  const running = dictation.state === "recording" || dictation.state === "transcribing";
  dictating.current = running;
  // A dictation that the blur left running and that ended with no text: the blur that was put off hides the bar now.
  useEffect(() => {
    if (running || !blurredWhileDictating.current) return;
    blurredWhileDictating.current = false;
    if (dictation.state === "idle" && !started.current && !document.hasFocus()) {
      forgetLater();
      hideBar("blur_after_dictation");
    }
  }, [running]);
  // RF-56: each "Hey Nexus" is a new request. The core tells the bar before showing it, and the reset is committed
  // at once, so nothing of the last request (phrase, answer, card, screen, a dictation's error) shows even for a frame.
  const wake = useWakeWord(dictation, () =>
    flushSync(() => {
      fromWake.current = true;
      if (r.thinking) cancelInterpret().catch(() => {});
      window.clearTimeout(forgetTimer.current);
      r.reset();
      setCut(false);
      setWaiting(false);
      setScreen(null);
      dismissDictation();
    }),
  );

  // RNF-07: what the bar shows, for the test MCP.
  const { card, reply, thinking, notice, sendError, saved } = r;
  const streaming = r.streamed !== null;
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
    if (choice && !event.ctrlKey && !event.altKey && box && box.selectionStart === 0 && box.selectionEnd === r.text.length) {
      event.preventDefault();
      return r.pick(choice);
    }
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (r.sending) return logBarKept("esc_card_sending");
    // RF-05: Esc stops an answer still being written, too: the one explicit cancel.
    if (thinking) cancelInterpret().catch(() => {});
    if (reply || thinking || notice || sendError || r.info) r.back();
    else close("esc");
  };

  return (
    <main className={r.started ? "bar bar-working" : "bar"} ref={root} onDragOver={onDragOver} onDrop={onDrop}>
      {r.started && (
        // The card's handle: dragging it moves the window.
        <header className="bar-head" data-tauri-drag-region>
          <span className="bar-head-title" data-tauri-drag-region>
            {r.asked || t("app.name")}
          </span>
          <button
            type="button"
            className="bar-close"
            aria-label={t("bar.close")}
            title={t("bar.close")}
            onClick={closeCard}
          >
            <Icon svg={dismiss} />
          </button>
        </header>
      )}
      {(attachment || pasted || screen) && (
        <div className="attachments">
          {attachment && <AttachmentTile attachment={attachment} onRemove={clearAttachment} />}
          {pasted && <AttachmentTile attachment={{ text: pasted }} onRemove={clearPasted} />}
          {screen && <AttachmentTile attachment={screen} onRemove={() => setScreen(null)} />}
        </div>
      )}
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
          value={r.text}
          readOnly={r.unanswered}
          onPaste={onPaste}
          onChange={(event) => {
            r.hold();
            // A pasted line break would only split the phrase.
            const value = event.target.value.replace(/\r?\n/g, " ");
            setCut(value.length > MAX_PHRASE);
            r.setText(value.slice(0, MAX_PHRASE));
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              r.submit();
            }
          }}
        />
        <kbd className="bar-esc">{t("bar.esc")}</kbd>
      </div>
      <div className="bar-body" ref={body}>
        <div className="bar-body-content" ref={content}>
          {r.text.length >= COUNT_FROM && (
            <p className="bar-line" aria-live="polite">
              {t(cut ? "bar.tooLong" : "bar.count", { count: r.text.length, max: MAX_PHRASE })}
            </p>
          )}
          {wake.heard && (
            <p className="bar-line bar-heard" role="status">
              {t("dictation.heard")}
            </p>
          )}
          <DictationLine dictation={dictation} handsFree={wake.handsFree} onDismiss={dismissDictation} />
          <RequestBody
            request={r}
            onOpen={(module) => {
              openMainWindow(module).catch(() => {});
              hideBar("open_app");
            }}
          />
        </div>
      </div>
    </main>
  );
}
