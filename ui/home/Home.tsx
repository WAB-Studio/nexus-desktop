import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { askBar } from "../api/bar";
import { settings } from "../api/settings";
import sparkle from "@fluentui/svg-icons/icons/sparkle_20_regular.svg?raw";
import { navigate } from "../window/navigate";
import { TONES, useSyncJobs } from "../window/Sync";
import { InboxPreview } from "./InboxPreview";
import { Reminders } from "./Reminders";
import { Timeline } from "./Timeline";
import { Today } from "./Today";
import "./home.css";

/** Home (RF-07): the ask field, what waits in the Inbox, what records now, the reminders to come and what happened today. */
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
      <div className="home-grid">
        <InboxPreview />
        <Today />
        <Reminders />
        <Timeline />
      </div>
    </section>
  );
}

/** Typing here is the bar's flow: Enter shows the bar with the phrase, which it interprets as if typed there. */
function AskField() {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [shortcut, setShortcut] = useState<string[]>([]);
  useEffect(() => {
    settings().then((saved) => setShortcut(saved.shortcut.split("+")), () => {});
  }, []);
  const send = () => {
    askBar(text.trim() || undefined).then(() => setText(""), () => {});
  };
  return (
    <label className="home-ask">
      <span className="home-ask-icon" aria-hidden dangerouslySetInnerHTML={{ __html: sparkle }} />
      <input
        className="home-ask-input"
        aria-label={t("window.home.askLabel")}
        placeholder={t("window.home.ask")}
        spellCheck={false}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          send();
        }}
      />
      {shortcut.length > 0 && (
        <span className="home-keys mono" aria-label={t("window.home.shortcut", { keys: shortcut.join("+") })}>
          {shortcut.map((key) => (
            <kbd key={key}>{t(`window.home.keys.${key}`, { defaultValue: key })}</kbd>
          ))}
        </span>
      )}
    </label>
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
