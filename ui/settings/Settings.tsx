import { Fragment, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { checkUpdate, installUpdate, settings, type Settings as Saved } from "../api/settings";
import { Button, Saving } from "../common/Button";
import { Disclosure } from "../common/Disclosure";
import { Skeleton } from "../common/Skeleton";
import { useView } from "../journey/journey";
import { TestMcpSwitch } from "../testing/TestMcpSwitch";
import { moveFocus } from "../window/keys";
import { Account } from "./Account";
import { Backup } from "./Backup";
import { ClaudeApps } from "./ClaudeApps";
import { ClaudeUpdates } from "./ClaudeUpdates";
import { Data } from "./Data";
import { Focus } from "./Focus";
import { DeepgramKey } from "./DeepgramKey";
import { GmailAccounts } from "./GmailAccounts";
import { Log } from "./Log";
import { Notifications } from "./Notifications";
import { General, Models, Modules, Shortcut } from "./Preferences";
import { Rules } from "./Rules";
import { HeyNexus } from "./HeyNexus";
import { keepSection, lastSection, SECTIONS, type Section } from "./sections";
import { StudyReminder } from "./StudyReminder";
import { Voice } from "./Voice";
import "./settings.css";

const QwenVoice = lazy(() => import("./QwenVoice"));
const VoiceCredits = lazy(() => import("./VoiceCredits"));
const Licences = lazy(() => import("./Licences"));

/**
 * Sets one setting: shows it at once, and on failure shows why and reloads what is really saved. Saves run one after
 * another, so a quick on-off reaches the core in order; the promise ends when this one has.
 */
export type Save = (change: Partial<Saved>, call: () => Promise<unknown>) => Promise<void>;

/** Settings (RF-14, RF-30, RF-40 to RF-43, RF-47, RF-50, RF-59, RF-60, RF-62, RF-66, RF-67, RNF-05, RNF-14), one tab at a time. */
export function Settings() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<Saved | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<Section>(lastSection);
  useView("settings", section);
  const queue = useRef(Promise.resolve());
  const [saving, setSaving] = useState(0);

  const choose = (next: Section) => {
    setSection(next);
    setError(null);
    keepSection(next);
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
      case "general":
        return (
          current && (
            <>
              <General settings={current} save={save} />
              <Shortcut settings={current} save={save} />
              <Keys />
            </>
          )
        );
      case "account":
        return <Account />;
      case "apps":
        return (
          <>
            <Modules save={save} />
            <div className="settings-group">
              <GmailAccounts />
            </div>
            <DeepgramKey />
            {current && <StudyReminder settings={current} save={save} />}
          </>
        );
      // The model, the rules Claude reads with every phrase, and the line for Claude Code.
      case "claude":
        return (
          <>
            {current && <Models settings={current} save={save} />}
            <Rules onError={setError} />
            <ClaudeApps />
          </>
        );
      case "voice":
        return (
          current && (
            <>
              <HeyNexus settings={current} save={save} />
              <Voice settings={current} save={save} reload={reload} />
              <fieldset className="settings-group">
                <legend>{t("settings.studyAidVoices")}</legend>
                <Suspense>
                  <QwenVoice />
                </Suspense>
                <Disclosure lazy summary={t("settings.voiceCredits")}>
                  <Suspense>
                    <VoiceCredits />
                  </Suspense>
                </Disclosure>
                <Disclosure lazy summary={t("settings.licences")}>
                  <Suspense>
                    <Licences />
                  </Suspense>
                </Disclosure>
              </fieldset>
            </>
          )
        );
      case "focus":
        return (
          <>
            <Notifications save={save} />
            <Focus onError={setError} />
          </>
        );
      case "system":
        return (
          <>
            {current && <Update settings={current} save={save} onError={setError} />}
            <Backup />
            <Data onError={setError} />
            <TestMcpSwitch />
            <div className="settings-group">
              <Disclosure lazy summary={t("settings.log")} summaryClassName="settings-title">
                <Log onError={setError} />
              </Disclosure>
            </div>
          </>
        );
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

function Update(props: { settings: Saved; save: Save; onError: (code: string) => void }) {
  const { t } = useTranslation();
  // `undefined` while checking, `false` if GitHub couldn't be reached.
  const [newer, setNewer] = useState<string | null | false | undefined>(undefined);
  const [installing, setInstalling] = useState(false);
  // The last install didn't work (here or in the background); Nexus tries again by itself.
  const [installFailed, setInstallFailed] = useState(false);
  const [diskFull, setDiskFull] = useState(false);
  // A dev build (`tauri:dev`) never updates.
  const [dev, setDev] = useState(false);

  const check = () => {
    setNewer(undefined);
    checkUpdate().then(
      (check) => {
        setNewer(check.version);
        setInstallFailed(check.installFailed);
        setDiskFull(check.diskFull);
      },
      (e) => {
        if (errorCode(e) !== "dev_build") return setNewer(false);
        setDev(true);
        setNewer(null);
      },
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
      else props.onError(code);
    });
  };

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.updates")}</legend>
      <p className="settings-hint">{t("settings.version", { version: props.settings.version })}</p>
      {newer === undefined && (
        <p className="settings-hint">
          <Saving>{t("settings.checking")}</Saving>
        </p>

      )}
      {newer === null && <p className="settings-hint">{t(dev ? "settings.devBuild" : "settings.upToDate")}</p>}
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
      <ClaudeUpdates {...props} />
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
