import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cancelInterpret } from "../api/interpret";
import { settings } from "../api/settings";
import { RequestBody } from "../bar/RequestBody";
import { MAX_PHRASE, useRequest } from "../bar/useRequest";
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
 * the floating bar's own flow and components; a pasted or dropped image goes with it (RF-49). */
function AskField() {
  const { t } = useTranslation();
  const [shortcut, setShortcut] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const r = useRequest({ input, onDone: () => r.reset() });
  const { attachment, clear, onPaste, onDragOver, onDrop } = r.attachments;
  useEffect(() => {
    settings().then((saved) => setShortcut(saved.shortcut.split("+")), () => {});
  }, []);
  const shows = r.started || r.notice !== null || r.info !== null;
  return (
    <div
      className="home-ask"
      onDragOver={onDragOver}
      onDrop={onDrop}
      onKeyDown={(event) => {
        // Esc anywhere in the field or its card: back to the phrase; it also stops an answer being written.
        if (event.key !== "Escape" || r.sending || !shows) return;
        event.preventDefault();
        if (r.thinking) cancelInterpret().catch(() => {});
        r.back();
      }}
    >
      {attachment && (
        <div className="attachments">
          <AttachmentTile attachment={attachment} onRemove={clear} />
        </div>
      )}
      <label className="home-ask-row">
        <Icon svg={sparkle} className="home-ask-icon" />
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
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            r.submit();
          }}
        />
        {shortcut.length > 0 && <Keys keys={shortcut} label={t("window.home.shortcut", { keys: shortcut.join("+") })} />}
      </label>
      {shows && (
        <div className="home-ask-body">
          <RequestBody request={r} onOpen={navigate} />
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
