import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { checkUpdate, installUpdate, settings, type Settings as Saved } from "../api/settings";
import { Button, Saving } from "../common/Button";
import { Skeleton } from "../common/Skeleton";
import { openMeetingsSettings } from "../meetings/settingsLink";
import { TestMcpSwitch } from "../testing/TestMcpSwitch";
import { moveFocus } from "../window/keys";
import { Account } from "./Account";
import { ClaudeApps } from "./ClaudeApps";
import { Data } from "./Data";
import { Focus } from "./Focus";
import { DeepgramKey } from "./DeepgramKey";
import { Notifications } from "./Notifications";
import { General, Models, Modules, Shortcut } from "./Preferences";
import { Rules } from "./Rules";
import { HeyNexus } from "./HeyNexus";
import { StudyReminder } from "./StudyReminder";
import { Voice } from "./Voice";
import "./settings.css";

/**
 * Sets one setting: shows it at once, and on failure shows why and reloads what is really saved. Saves run one after
 * another, so a quick on-off reaches the core in order; the promise ends when this one has.
 */
export type Save = (change: Partial<Saved>, call: () => Promise<unknown>) => Promise<void>;

const SECTIONS = [
  "account",
  "modules",
  "general",
  "notifications",
  "focus",
  "keyboard",
  "claude",
  "voice",
  "connections",
  "data",
  "updates",
  "testing",
] as const;
type Section = (typeof SECTIONS)[number];

// The last section chosen opens again next time.
const STORAGE_KEY = "settings.section";
const lastSection = (): Section => {
  const stored = localStorage.getItem(STORAGE_KEY);
  return SECTIONS.find((section) => section === stored) ?? SECTIONS[0];
};

/** Settings (RF-40 to RF-43, RF-47, RF-50, RF-59, RNF-05, RNF-14), one section at a time. */
export function Settings() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<Saved | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<Section>(lastSection);
  const queue = useRef(Promise.resolve());
  const [saving, setSaving] = useState(0);

  const choose = (next: Section) => {
    setSection(next);
    setError(null);
    localStorage.setItem(STORAGE_KEY, next);
  };

  const reload = () => settings().then(setCurrent, (e) => setError(errorCode(e)));
  useEffect(() => {
    reload();
  }, []);

  const save: Save = (change, call) => {
    setCurrent((saved) => saved && { ...saved, ...change });
    setSaving((count) => count + 1);
    const done = queue.current
      .then(call)
      .then(
        () => setError(null),
        (e) => {
          setError(errorCode(e));
          settings().then(setCurrent, () => {});
        },
      )
      .finally(() => setSaving((count) => count - 1));
    queue.current = done;
    return done;
  };

  const body = (id: Section): ReactNode => {
    switch (id) {
      case "account":
        return <Account />;
      case "modules":
        return (
          <>
            <Modules save={save} />
            {current && <StudyReminder settings={current} save={save} />}
          </>
        );
      case "general":
        return current && <General settings={current} save={save} />;
      case "notifications":
        return <Notifications save={save} />;
      case "focus":
        return <Focus onError={setError} />;
      // The model and the rules Claude reads with every phrase.
      case "claude":
        return (
          <>
            {current && <Models settings={current} save={save} />}
            <Rules onError={setError} />
          </>
        );
      case "voice":
        return (
          current && (
            <>
              <HeyNexus settings={current} save={save} />
              <Voice settings={current} save={save} reload={reload} />
            </>
          )
        );
      case "connections":
        return (
          <>
            <DeepgramKey />
            <ClaudeApps />
            {/* Meetings' own settings moved to the Meetings view's gear, as Meeting Transcriber's. */}
            <p className="settings-hint">
              <button type="button" className="button" onClick={() => openMeetingsSettings()}>
                {t("settings.meetingsMoved")}
              </button>
            </p>
          </>
        );
      case "data":
        return <Data onError={setError} />;
      case "updates":
        return current && <Update version={current.version} onError={setError} />;
      case "keyboard":
        return (
          <>
            {current && <Shortcut settings={current} save={save} />}
            <Keys />
          </>
        );
      case "testing":
        return <TestMcpSwitch />;
    }
  };

  return (
    <section className="view settings">
      <header className="view-header">
        <h1>{t("window.settings")}</h1>
        {saving > 0 && <Saving />}
        {/* In the header, beside the title, so an error never pushes the page down. */}
        {error && (
          <p role="alert" className="settings-error">
            {t(`settings.errors.${error}`, { defaultValue: t("settings.errors.failed") })}
          </p>
        )}
      </header>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t("settings.sectionsLabel")} onKeyDown={moveFocus}>
          <ul className="settings-nav-list">
            {SECTIONS.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  data-item
                  className="settings-nav-item"
                  aria-current={id === section ? "page" : undefined}
                  onClick={() => choose(id)}
                >
                  {t(`settings.sections.${id}`)}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        {/* Most sections need the saved settings: their shape until the first read answers. */}
        <div className="settings-section">{current || error ? body(section) : <Skeleton shape="lines" count={6} />}</div>
      </div>
    </section>
  );
}

function Update({ version, onError }: { version: string; onError: (code: string) => void }) {
  const { t } = useTranslation();
  // `undefined` while checking, `false` if GitHub couldn't be reached.
  const [newer, setNewer] = useState<string | null | false | undefined>(undefined);
  const [installing, setInstalling] = useState(false);
  // The last install didn't work (here or in the background); Nexus tries again by itself.
  const [installFailed, setInstallFailed] = useState(false);
  const [diskFull, setDiskFull] = useState(false);

  const check = () => {
    setNewer(undefined);
    checkUpdate().then(
      (check) => {
        setNewer(check.version);
        setInstallFailed(check.installFailed);
        setDiskFull(check.diskFull);
      },
      () => setNewer(false),
    );
  };
  useEffect(check, []);

  const install = () => {
    setInstalling(true);
    setInstallFailed(false);
    setDiskFull(false);
    installUpdate().catch((e) => {
      setInstalling(false);
      const code = errorCode(e);
      if (code === "failed") setInstallFailed(true);
      else if (code === "disk_full") setDiskFull(true);
      else onError(code);
    });
  };

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.updates")}</legend>
      <p className="settings-hint">{t("settings.version", { version })}</p>
      {newer === undefined && (
        <p className="settings-hint">
          <Saving>{t("settings.checking")}</Saving>
        </p>

      )}
      {newer === null && <p className="settings-hint">{t("settings.upToDate")}</p>}
      {newer === false && (
        <>
          <p role="alert" className="settings-error">
            {t("settings.checkFailed")}
          </p>
          <Button className="settings-button" onClick={check}>
            {t("settings.checkAgain")}
          </Button>
        </>
      )}
      {(installFailed || diskFull) && (
        <p role="alert" className="settings-error">
          {t(diskFull ? "settings.diskFull" : "settings.installFailed")}
        </p>
      )}
      {newer && (
        <Button className="settings-button button-primary" pending={installing} onClick={install}>
          {t(installing ? "settings.installing" : "settings.updateTo", { version: newer })}
        </Button>

      )}
    </fieldset>
  );
}

// RNF-16: the keys that work everywhere in Nexus.
const KEYS = ["panes", "sidebar", "lists", "dictate", "enter", "escape"];

function Keys() {
  const { t } = useTranslation();
  return (
    <fieldset className="settings-group">
      <legend>{t("settings.keyboard")}</legend>
      <dl className="settings-keys">
        {KEYS.map((key) => (
          <Fragment key={key}>
            <dt>
              <kbd>{t(`settings.keys.${key}.key`)}</kbd>
            </dt>
            <dd>{t(`settings.keys.${key}.does`)}</dd>
          </Fragment>
        ))}
      </dl>
    </fieldset>
  );
}
