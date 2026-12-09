import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import {
  databaseSize,
  deleteData,
  exportData,
  openLog,
  openRulesFile,
  rulesFiles,
  type RulesFile,
} from "../api/settings";

/** An empty date means no limit on that side. */
const range = (from: string, to: string): [number, number] => [
  from ? new Date(`${from}T00:00`).getTime() : 0,
  to ? new Date(`${to}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER,
];

/** RF-41 (rules files), RF-42 (database) and RF-43 (log). */
export function Data({ onError }: { onError: (code: string) => void }) {
  const { t, i18n } = useTranslation();
  const [rules, setRules] = useState<RulesFile[]>([]);
  const [size, setSize] = useState<number | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    rulesFiles().then(setRules, (e) => onError(errorCode(e)));
    databaseSize().then(setSize, (e) => onError(errorCode(e)));
  }, [onError]);

  const fail = (e: unknown) => onError(errorCode(e));
  const megabytes = new Intl.NumberFormat(i18n.language, {
    style: "unit",
    unit: "megabyte",
    maximumFractionDigits: 1,
  });

  const exportRange = () => {
    setDone(null);
    exportData(...range(from, to)).then((saved) => setDone(saved ? t("settings.exported") : null), fail);
  };

  const deleteRange = () => {
    setConfirming(false);
    deleteData(...range(from, to)).then((count) => {
      setDone(t("settings.deleted", { count }));
      databaseSize().then(setSize, fail);
    }, fail);
  };

  return (
    <>
      <fieldset className="settings-group">
        <legend>{t("settings.rules")}</legend>
        <p className="settings-hint">{t("settings.rulesHint")}</p>
        {rules.length === 0 && <p className="settings-hint">{t("settings.rulesEmpty")}</p>}
        {rules.map((file) => (
          <div key={`${file.module}/${file.file}`} className="settings-row">
            <span>
              {t(`${file.module}.name`, { defaultValue: file.module })} · {file.file}
            </span>
            <button type="button" className="settings-button" onClick={() => openRulesFile(file).catch(fail)}>
              {t("settings.open")}
            </button>
          </div>
        ))}
      </fieldset>

      <fieldset className="settings-group">
        <legend>{t("settings.data")}</legend>
        {size !== null && (
          <p className="settings-hint">{t("settings.size", { size: megabytes.format(size / 1e6) })}</p>
        )}
        <div className="settings-row">
          <label className="settings-field">
            {t("settings.from")}
            <input type="date" className="settings-input" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="settings-field">
            {t("settings.to")}
            <input type="date" className="settings-input" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <p className="settings-hint">{t("settings.rangeHint")}</p>
        <div className="settings-row">
          <button type="button" className="settings-button" onClick={exportRange}>
            {t("settings.export")}
          </button>
          {confirming ? (
            <>
              <span>{t("settings.confirmDelete")}</span>
              <button type="button" className="settings-button settings-danger" onClick={deleteRange}>
                {t("settings.deleteYes")}
              </button>
              <button type="button" className="settings-button" onClick={() => setConfirming(false)}>
                {t("settings.cancel")}
              </button>
            </>
          ) : (
            <button type="button" className="settings-button" onClick={() => setConfirming(true)}>
              {t("settings.delete")}
            </button>
          )}
        </div>
        {done && (
          <p role="status" className="settings-hint">
            {done}
          </p>
        )}
      </fieldset>

      <fieldset className="settings-group">
        <legend>{t("settings.log")}</legend>
        <p className="settings-hint">{t("settings.logHint")}</p>
        <div className="settings-row">
          <button type="button" className="settings-button" onClick={() => openLog().catch(fail)}>
            {t("settings.openLog")}
          </button>
        </div>
      </fieldset>
    </>
  );
}
