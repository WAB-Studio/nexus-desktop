import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { clearLog, logEntries, logJourney, type LogEntry, type LogLevel, type LogPage } from "../api/log";
import { openLog } from "../api/settings";
import { ActionButton } from "../common/Button";
import { Copy } from "../common/Copy";
import { Picker } from "../common/Picker";
import "./log.css";

const LEVELS: LogLevel[] = ["info", "warn", "error"];
const JOURNEY_MS = 15 * 60_000;

/** The journey as plain text, oldest first: time, window (`core` for Nexus's own lines), area and event. */
function journeyText(entries: LogEntry[], language: string) {
  return entries
    .map(({ at, level, area, message }) => {
      const [, from, event] = message.match(/^\[([\w-]+)\] (.*)$/s) ?? [null, "core", message];
      const time = new Date(at).toLocaleTimeString(language, { hour12: false });
      return `${time} ${from} ${area}${level === "info" ? "" : ` ${level.toUpperCase()}`}: ${event}`;
    })
    .join("\n");
}

/** RF-43 (the log file) and RF-67 (the log table): the newest lines, filtered by level and area. */
export function Log({ onError }: { onError: (code: string) => void }) {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState<LogPage | null>(null);
  // "" is every level or area.
  const [level, setLevel] = useState("");
  const [area, setArea] = useState("");
  const levelId = useId();
  const areaId = useId();

  const load = () =>
    logEntries((level || null) as LogLevel | null, area || null).then(setPage, (e) => onError(errorCode(e)));
  useEffect(() => {
    void load();
  }, [level, area]);

  const time = (at: number) => new Date(at).toLocaleString(i18n.language);
  const entries = page?.entries ?? [];
  const text = entries
    .map((entry) => `${time(entry.at)} ${entry.level.toUpperCase()} ${entry.area}: ${entry.message}`)
    .join("\n");
  const every = { value: "", label: t("log.all") };

  return (
    <fieldset className="settings-group">
      <legend>{t("settings.log")}</legend>
      <div className="settings-row">
        <span className="settings-field">
          <label htmlFor={levelId}>{t("log.level")}</label>
          <Picker
            id={levelId}
            label={t("log.level")}
            value={level}
            choices={[every, ...LEVELS.map((value) => ({ value, label: t(`log.levels.${value}`) }))]}
            onChange={setLevel}
          />
        </span>
        <span className="settings-field">
          <label htmlFor={areaId}>{t("log.area")}</label>
          <Picker
            id={areaId}
            label={t("log.area")}
            value={area}
            choices={[every, ...(page?.areas ?? []).map((value) => ({ value, label: value }))]}
            onChange={setArea}
          />
        </span>
      </div>
      <div className="settings-row">
        <Copy text={text} />
        {/* RF-67: what the person pastes when reporting a problem. */}
        <Copy
          text={() => logJourney(Date.now() - JOURNEY_MS).then((lines) => journeyText(lines, i18n.language))}
          label={t("log.journeyLabel")}
        >
          {t("log.journey")}
        </Copy>
        <ActionButton
          className="settings-button"
          disabled={entries.length === 0}
          action={() => clearLog().then(load, (e) => onError(errorCode(e)))}
        >
          {t("log.clear")}
        </ActionButton>
        <ActionButton className="settings-button" action={() => openLog().catch((e) => onError(errorCode(e)))}>
          {t("settings.openLog")}
        </ActionButton>
      </div>
      {page && entries.length === 0 ? (
        <p className="settings-hint">{t("log.empty")}</p>
      ) : (
        <div className="log-scroll" tabIndex={0} role="region" aria-label={t("log.lines")}>
          <table className="log-table">
            <thead>
              <tr>
                <th scope="col">{t("log.time")}</th>
                <th scope="col">{t("log.level")}</th>
                <th scope="col">{t("log.area")}</th>
                <th scope="col">{t("log.message")}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, index) => (
                <tr key={index} className={`log-${entry.level}`}>
                  <td className="log-nowrap">{time(entry.at)}</td>
                  <td className="log-nowrap">{t(`log.levels.${entry.level}`)}</td>
                  <td className="log-nowrap">{entry.area}</td>
                  <td>{entry.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </fieldset>
  );
}
