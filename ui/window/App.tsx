import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listModules, onModulesChanged, setModuleEnabled, type ModuleInfo } from "../api/modules";
import "./App.css";

export function App() {
  const { t } = useTranslation();
  const [modules, setModules] = useState<ModuleInfo[]>([]);

  useEffect(() => {
    listModules().then(setModules);
    const unlisten = onModulesChanged(setModules);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  return (
    <main className="window">
      <h1>{t("app.name")}</h1>
      {modules.length === 0 ? (
        <p>{t("modules.empty")}</p>
      ) : (
        <ul className="modules">
          {modules.map((module) => (
            <li key={module.id}>
              <label>
                <input
                  type="checkbox"
                  checked={module.enabled}
                  onChange={(event) => setModuleEnabled(module.id, event.target.checked)}
                />
                {t(`${module.id}.name`)}
              </label>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
