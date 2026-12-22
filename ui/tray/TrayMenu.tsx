import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  fitTrayMenu,
  onTrayMenuShown,
  trayMenu,
  trayMenuAction,
  type TrayAction,
  type TrayMenuView,
} from "../api/tray";
import { clock, elapsed, useClock, useNow } from "../meetings/live";
import { brandLogo } from "../window/icons";
import "./tray.css";

const MUTE_LENGTHS = [
  ["mute-hour", "notifications.mute.hour"],
  ["mute-tomorrow", "notifications.mute.tomorrow"],
  ["mute-until-on", "notifications.mute.untilOn"],
] as const;

const UPDATE = {
  now: "app.update",
  meeting: "app.updateAfterMeeting",
  study: "app.updateAfterStudy",
} as const;

/** `Ctrl+Alt+Space` as the design writes a shortcut: `Ctrl Alt ␣`. */
const keys = (shortcut: string) => shortcut.replaceAll("+", " ").replace(/\bSpace\b/, "␣");

/**
 * The tray's menu as the redesign draws it (RF-07): Nexus and whether everything synced, open Nexus or the bar, stop
 * a recording (RF-28), TimeLog's lines (RF-24), mute notifications (RF-47), Focus mode (RF-59), an update, Settings
 * and Quit. Arrows move between the entries, Esc closes it; the core hides it when it loses the focus.
 */
export function TrayMenu() {
  const { t } = useTranslation();
  const [view, setView] = useState<TrayMenuView | null>(null);
  const [muteOpen, setMuteOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const now = useNow();
  const recordings = now.flatMap((meeting) => (meeting.stage.kind === "recording" ? [meeting.stage] : []));
  const time = useClock(recordings.length > 0);

  useEffect(() => {
    const read = () => {
      setMuteOpen(false);
      trayMenu().then(setView, () => {});
    };
    read();
    const stop = onTrayMenuShown(read);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  // Shown again or changed: the window takes the menu's height and the keyboard is on its first entry.
  useEffect(() => {
    const element = menu.current;
    if (!element) return;
    const observer = new ResizeObserver(() => fitTrayMenu(document.body.offsetHeight).catch(() => {}));
    observer.observe(element);
    element.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => observer.disconnect();
  }, [view]);

  const act = (action: TrayAction) => trayMenuAction(action).catch(() => {});

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      act("close");
      return;
    }
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    items[(to + items.length) % items.length]?.focus();
  };

  if (!view) return null;
  const state = () => {
    if (view.paused) return t("tray.terms");
    return view.pending === 0 && !view.failing ? t("tray.synced") : t("tray.pending", { count: view.pending });
  };
  const item = (action: TrayAction, label: string) => (
    <button role="menuitem" className="tray-item" onClick={() => act(action)}>
      {label}
    </button>
  );
  return (
    <div ref={menu} role="menu" aria-label={t("app.name")} className="tray-menu" onKeyDown={onKeyDown}>
      <div className="tray-head">
        <img className="tray-logo" src={brandLogo} alt="" />
        <div>
          <div className="tray-name">{t("tray.title", { version: view.version })}</div>
          <div className="tray-sync">{state()}</div>
        </div>
      </div>
      <div role="separator" className="tray-separator" />
      {item("open", t("app.open"))}
      <button role="menuitem" className="tray-item" onClick={() => act("bar")}>
        {t("tray.bar")}
        <span className="tray-keys">{keys(view.shortcut)}</span>
      </button>
      {recordings.length > 0 && (
        <button role="menuitem" className="tray-item tray-stop" onClick={() => act("stop-recording")}>
          <span className="tray-dot" aria-hidden />
          {t("tray.stop", { time: clock(elapsed(recordings[0], time)).replace(/^0:/, "") })}
        </button>
      )}
      <div role="separator" className="tray-separator" />
      {view.lines.map((line) => (
        <div key={line} className="tray-line">
          {line}
        </div>
      ))}
      {view.muted ? (
        item("unmute", t("notifications.mute.end"))
      ) : (
        <button
          role="menuitem"
          className="tray-item"
          aria-haspopup="true"
          aria-expanded={muteOpen}
          onClick={() => setMuteOpen((open) => !open)}
        >
          {t("notifications.mute.name")}
          <span className="tray-keys" aria-hidden>
            {muteOpen ? "▾" : "▸"}
          </span>
        </button>
      )}
      {muteOpen &&
        MUTE_LENGTHS.map(([action, label]) => (
          <button key={action} role="menuitem" className="tray-item tray-sub" onClick={() => act(action)}>
            {t(label)}
          </button>
        ))}
      <button
        role="menuitemcheckbox"
        aria-checked={view.focus}
        className="tray-item"
        onClick={() => act("focus")}
      >
        {t("focus.name")}
        <span className="tray-keys" aria-hidden>
          {view.focus ? "✓" : ""}
        </span>
      </button>
      {view.update && (
        <button role="menuitem" className="tray-item" disabled={view.update[1] !== null} onClick={() => act("update")}>
          {t(UPDATE[view.update[1] ?? "now"], { version: view.update[0] })}
        </button>
      )}
      {item("settings", t("tray.settings"))}
      {item("quit", t("app.quit"))}
    </div>
  );
}
