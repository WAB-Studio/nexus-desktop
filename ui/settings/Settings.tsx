import { Fragment, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { checkUpdate, installUpdate, settings, type Settings as Saved } from "../api/settings";
import { MeetingsSettings } from "../meetings/MeetingsSettings";
import { TestMcpSwitch } from "../testing/TestMcpSwitch";
import { moveFocus } from "../window/keys";
import { navigate } from "../window/navigate";
import { Account } from "./Account";
import { Data } from "./Data";
import { DeepgramKey } from "./DeepgramKey";
import { GmailAccount } from "./GmailAccount";
import { General, Models, Modules } from "./Preferences";
import { Rules } from "./Rules";
import "./settings.css";

/** Sets one setting: shows it at once, and on failure shows why and reloads what is really saved. */
export type Save = (change: Partial<Saved>, call: () => Promise<unknown>) => void;

const SECTIONS = [
  "account",
  "modules",
  "general",
  "claude",
  "connections",
  "meetings",
  "rules",
  "data",
  "updates",
  "keyboard",
  "testing",
] as const;
type Section = (typeof SECTIONS)[number];

// The last section chosen opens again next time.
const STORAGE_KEY = "settings.section";
const lastSection = (): Section => {
  const stored = localStorage.getItem(STORAGE_KEY);
  return SECTIONS.find((section) => section === stored) ?? SECTIONS[0];
};

/** Opens Settings on one section (and one of its pages, read once by that section), as a link from another view does. */
export function openSettingsAt(section: Section, page?: string) {
  localStorage.setItem(STORAGE_KEY, section);
  if (page) localStorage.setItem(PAGE_KEY, page);
  navigate("settings");
}

const PAGE_KEY = "settings.page";

/** The page a link asked for, once. */
export function takeSettingsPage(): string | null {
  const page = localStorage.getItem(PAGE_KEY);
  localStorage.removeItem(PAGE_KEY);
  return page;
}

/** Settings (RF-40 to RF-43, RNF-05, RNF-14), one section at a time. */
export function Settings() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<Saved | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<Section>(lastSection);

  const choose = (next: Section) => {
    setSection(next);
    setError(null);
    localStorage.setItem(STORAGE_KEY, next);
  };

  useEffect(() => {
    settings().then(setCurrent, (e) => setError(errorCode(e)));
  }, []);

  const save: Save = (change, call) => {
    setCurrent((saved) => saved && { ...saved, ...change });
    call().then(
      () => setError(null),
      (e) => {
        setError(errorCode(e));
        settings().then(setCurrent, () => {});
      },
    );
  };

  const body = (id: Section): ReactNode => {
    switch (id) {
      case "account":
        return <Account />;
      case "modules":
        return <Modules save={save} />;
      case "general":
        return current && <General settings={current} save={save} />;
      case "claude":
        return current && <Models settings={current} save={save} />;
      case "connections":
        return (
          <>
            <GmailAccount />
            <DeepgramKey />
          </>
        );
      case "meetings":
        return <MeetingsSettings />;
      case "rules":
        return <Rules onError={setError} />;
      case "data":
        return <Data onError={setError} />;
      case "updates":
        return current && <Update version={current.version} onError={setError} />;
      case "keyboard":
        return <Keys />;
      case "testing":
        return <TestMcpSwitch />;
    }
  };

  return (
    // Meetings' ten tabs need the wide column to fit on one row (R3-11).
    <section className={`view settings${section === "meetings" ? " wide" : ""}`}>
      <header className="view-header">
        <h1>{t("window.settings")}</h1>
      </header>
      {error && (
        <p role="alert" className="settings-error">
          {t(`settings.errors.${error}`, { defaultValue: t("settings.errors.failed") })}
        </p>
      )}
      <div className="settings-layout">
        <nav aria-label={t("settings.sectionsLabel")} onKeyDown={moveFocus}>
          <ul className="sidebar-list">
            {SECTIONS.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  data-item
                  className="sidebar-item"
                  aria-current={id === section ? "page" : undefined}
                  onClick={() => choose(id)}
                >
                  {t(`settings.sections.${id}`)}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="settings-section">{body(section)}</div>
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
      {newer === undefined && <p className="settings-hint">{t("settings.checking")}</p>}
      {newer === null && <p className="settings-hint">{t("settings.upToDate")}</p>}
      {newer === false && (
        <>
          <p role="alert" className="settings-error">
            {t("settings.checkFailed")}
          </p>
          <button type="button" className="settings-button" onClick={check}>
            {t("settings.checkAgain")}
          </button>
        </>
      )}
      {(installFailed || diskFull) && (
        <p role="alert" className="settings-error">
          {t(diskFull ? "settings.diskFull" : "settings.installFailed")}
        </p>
      )}
      {newer && (
        <button type="button" className="settings-button button-primary" disabled={installing} onClick={install}>
          {t(installing ? "settings.installing" : "settings.updateTo", { version: newer })}
        </button>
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
