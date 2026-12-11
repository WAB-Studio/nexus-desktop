import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listModules, type ModuleInfo } from "../api/modules";
import { logoFor } from "../window/icons";
import { GmailAccounts } from "./GmailAccounts";

/** RNF-05: the apps this one session signs in to (the enabled websites), and the Gmail accounts for receipts (RF-14). */
export function ConnectedApps() {
  const { t } = useTranslation();
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  useEffect(() => {
    listModules().then((all) => setModules(all ?? []), () => {});
  }, []);
  const apps = modules.filter(({ enabled, view }) => enabled && view.kind === "web");
  return (
    <ul className="account-apps">
      {apps.map(({ id }) => (
        <li key={id} className="account-app">
          <img className="logo account-app-logo" src={logoFor(id)} alt="" />
          <span className="account-app-name">{t(`${id}.name`, { defaultValue: id })}</span>
          <span className="account-app-state">{t("settings.account.connected")}</span>
        </li>
      ))}
      <li className="account-app">
        <GmailAccounts />
      </li>
    </ul>
  );
}
