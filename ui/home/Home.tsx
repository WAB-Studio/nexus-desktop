import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cancelDictation, dictationField } from "../api/dictation";
import { cancelInterpret } from "../api/interpret";
import { MAX_PHRASE } from "../common/attachment";
import { settings } from "../api/settings";
import { MicBadge } from "../bar/BarStates";
import { DictationLine } from "../bar/DictationLine";
import { RequestBody } from "../bar/RequestBody";
import { useDictation } from "../bar/useDictation";
import { useRequest } from "../bar/useRequest";
import { AttachmentTile } from "../common/AttachmentTile";
import { Keys } from "../common/ShortcutRecorder";
import sparkle from "@fluentui/svg-icons/icons/sparkle_20_regular.svg?raw";
import { navigate } from "../window/navigate";
import { TONES, useSyncJobs } from "../window/Sync";
import { InboxPreview } from "./InboxPreview";
import { Recording } from "./Recording";
import { Reminders } from "./Reminders";
import { Timeline } from "./Timeline";
import "./home.css";
import { Icon } from "../common/Icon";

/** Home (RF-07): the ask field, what records now, what waits in the Inbox, the reminders to come and what happened today. */
export function Home() {
  const { t, i18n } = useTranslation();
  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? "morning" : hour < 19 ? "afternoon" : "evening";
  const date = new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "short" }).format(now);

  return (
    <section className="view home" aria-labelledby="home-title">
      <header className="view-header">
        <div>
          <p className="home-date mono">{date}</p>
          <h1 id="home-title">{t(`window.home.greeting.${greeting}`)}</h1>
        </div>
        <SyncState />
      </header>
      <AskField />
      <div className="home-cards">
        <Recording />
        <InboxPreview />
        <Reminders />
        <Timeline />
      </div>
    </section>
  );
}

/** Typing here runs the request in this window (RF-01): its progress, card, choices or answer show under the field, with
 * the floating bar's own flow and components; a pasted or dropped image, or a long pasted text, goes with it
 * (RF-49). RF-06: while it has the focus, holding Ctrl+Space dictates into it as in the bar. */
function AskField() {
  const { t } = useTranslation();
  const [shortcut, setShortcut] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const r = useRequest({ input, onDone: () => r.reset() });
  const { attachment, clear, pasted, clearPasted, onPaste, onDragOver, onDrop } = r.attachments;
  const [dictation, dismissDictation] = useDictation(
    "main",
    (spoken) => void r.dictated(spoken),
    (heard) => r.setText(heard.slice(0, MAX_PHRASE)),
  );
  useEffect(() => {
    settings().then((saved) => setShortcut(saved.shortcut.split("+")), () => {});
    // Leaving Home with the field focused gives Ctrl+Space back.
    return () => void dictationField(false);
  }, []);
  const shows = r.started || r.notice !== null || r.info !== null;
  const dictating = dictation.state !== "idle" && dictation.state !== "cancelled";
  return (
    <div
      className="home-ask"
      onDragOver={onDragOver}
      onDrop={onDrop}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // RF-06: Esc ends a dictation, as in the bar.
        if (dictation.state === "recording" || dictation.state === "transcribing") cancelDictation().catch(() => {});
        // Esc anywhere in the field or its card: back to the phrase; it also stops an answer being written.
        if (r.sending || !shows) return;
        event.preventDefault();
        if (r.thinking) cancelInterpret().catch(() => {});
        r.back();
      }}
    >
      {(attachment || pasted) && (
        <div className="attachments">
          {attachment && <AttachmentTile attachment={attachment} onRemove={clear} />}
          {pasted && <AttachmentTile attachment={{ text: pasted }} onRemove={clearPasted} />}
        </div>
      )}
      <label className="home-ask-row">
        {dictation.state === "recording" ? <MicBadge /> : <Icon svg={sparkle} className="home-ask-icon" />}
        <input
          ref={input}
          className="home-ask-input"
          aria-label={t(r.card ? "bar.correction" : "window.home.askLabel")}
          placeholder={t(r.card ? "bar.correction" : "window.home.ask")}
          spellCheck={false}
          maxLength={MAX_PHRASE}
          value={r.text}
          readOnly={r.unanswered}
          onChange={(event) => {
            r.hold();
            r.setText(event.target.value);
          }}
          onPaste={onPaste}
          onFocus={() => void dictationField(true)}
          onBlur={() => void dictationField(false)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            r.submit();
          }}
        />
        {shortcut.length > 0 && <Keys keys={shortcut} label={t("window.home.shortcut", { keys: shortcut.join("+") })} />}
      </label>
      {(shows || dictating) && (
        <div className="home-ask-body">
          <DictationLine dictation={dictation} handsFree={false} onDismiss={dismissDictation} />
          {shows && <RequestBody request={r} onOpen={navigate} />}
        </div>
      )}
    </div>
  );
}

/** "All synced", or what waits or fails, from the background jobs (RF-39); it opens Sync. */
function SyncState() {
  const { t } = useTranslation();
  // The same reading and tones as the Sync view, so Home never says "All synced" while Sync shows some waiting.
  const [jobs] = useSyncJobs();
  if (!jobs) return null;
  const failing = jobs.filter((job) => TONES[job.state] === "fail").length;
  const waiting = jobs.filter((job) => TONES[job.state] === "wait").length;
  const [tone, text] = failing
    ? ["fail", t("window.home.syncFailing", { count: failing })]
    : waiting
      ? ["wait", t("window.home.syncWaiting", { count: waiting })]
      : ["ok", t("window.home.synced")];
  return (
    <button type="button" className="link home-sync" onClick={() => navigate("sync")}>
      <span className={`home-sync-dot home-sync-${tone}`} aria-hidden />
      {text}
    </button>
  );
}
