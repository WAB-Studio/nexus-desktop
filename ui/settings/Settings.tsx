import { Fragment, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { checkUpdate, installUpdate, settings, type Settings as Saved } from "../api/settings";
import { TestMcpSwitch } from "../testing/TestMcpSwitch";
import { Account } from "./Account";
import { Data } from "./Data";
import { DeepgramKey } from "./DeepgramKey";
import { GmailAccount } from "./GmailAccount";
import { Preferences } from "./Preferences";
import "./settings.css";

/** Sets one setting: shows it at once, and on failure shows why and reloads what is really saved. */
export type Save = (change: Partial<Saved>, call: () => Promise<unknown>) => void;

/** Settings (RF-40 to RF-43, RNF-05, RNF-14). */
export function Settings() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<Saved | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <section className="view settings">
      <h1>{t("window.settings")}</h1>
      {error && (
        <p role="alert" className="settings-error">
          {t(`settings.errors.${error}`, { defaultValue: t("settings.errors.failed") })}
        </p>
      )}
      <Account />
      {current && <Preferences settings={current} save={save} />}
      <GmailAccount />
      <DeepgramKey />
      <Data onError={setError} />
      <TestMcpSwitch />
      {current && <Update version={current.version} onError={setError} />}
      <Keys />
    </section>
  );
}

function Update({ version, onError }: { version: string; onError: (code: string) => void }) {
  const { t } = useTranslation();
  // `undefined` while checking, `false` if GitHub couldn't be reached.
  const [newer, setNewer] = useState<string | null | false | undefined>(undefined);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    checkUpdate().then(setNewer, () => setNewer(false));
  }, []);

  const install = () => {
    setInstalling(true);
    installUpdate().catch((e) => {
      setInstalling(false);
      onError(errorCode(e));
    });
  };

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.updates")}</legend>
      <p className="settings-hint">{t("settings.version", { version })}</p>
      {newer === undefined && <p className="settings-hint">{t("settings.checking")}</p>}
      {newer === null && <p className="settings-hint">{t("settings.upToDate")}</p>}
      {newer && (
        <button type="button" className="settings-button" disabled={installing} onClick={install}>
          {t(installing ? "settings.installing" : "settings.updateTo", { version: newer })}
        </button>
      )}
    </fieldset>
  );
}

// RNF-16: the keys that work everywhere in Nexus.
const KEYS = ["panes", "lists", "dictate", "enter", "escape"];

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
