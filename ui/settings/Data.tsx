import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { databaseSize, deleteData, exportData, openLog } from "../api/settings";
import { DateField } from "../cards/DateField";
import { ActionButton, Button } from "../common/Button";
import { useAction } from "../common/useAction";

/** An empty date means no limit on that side. */
const range = (from: string, to: string): [number, number] => [
  from ? new Date(`${from}T00:00`).getTime() : 0,
  to ? new Date(`${to}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER,
];

/** RF-42 (database) and RF-43 (log). */
export function Data({ onError }: { onError: (code: string) => void }) {
  const { t, i18n } = useTranslation();
  const [size, setSize] = useState<number | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const fromId = useId();
  const toId = useId();
  // `null` until Delete… is first pressed; back to `false`, Delete… takes the keyboard again (RNF-16).
  const [confirming, setConfirming] = useState<boolean | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    databaseSize().then(setSize, (e) => onError(errorCode(e)));
  }, [onError]);

  const fail = (e: unknown) => onError(errorCode(e));
  const megabytes = new Intl.NumberFormat(i18n.language, {
    style: "unit",
    unit: "megabyte",
    maximumFractionDigits: 1,
  });

  const exporting = useAction(() => {
    setDone(null);
    return exportData(...range(from, to)).then((saved) => setDone(saved ? t("settings.exported") : null), fail);
  });

  const deleting = useAction(() =>
    deleteData(...range(from, to))
      .then((count) => {
        setDone(t("settings.deleted", { count }));
        databaseSize().then(setSize, fail);
      }, fail)
      .finally(() => setConfirming(false)),
  );

  return (
    <>
      <fieldset className="settings-group">
        <legend>{t("settings.data")}</legend>
        {size !== null && (
          <p className="settings-hint">{t("settings.size", { size: megabytes.format(size / 1e6) })}</p>
        )}
        <div className="settings-row">
          {/* The UI language's date order, never WebView2's (R3-16). */}
          <span className="settings-field">
            <label htmlFor={fromId}>{t("settings.from")}</label>
            <DateField id={fromId} path="" value={from} optional onEdit={(_, day) => setFrom(day as string)} onSave={() => {}} />
          </span>
          <span className="settings-field">
            <label htmlFor={toId}>{t("settings.to")}</label>
            <DateField id={toId} path="" value={to} optional onEdit={(_, day) => setTo(day as string)} onSave={() => {}} />
          </span>
        </div>
        <p className="settings-hint">{t("settings.rangeHint")}</p>
        <div className="settings-row">
          <Button className="settings-button" pending={exporting.pending} onClick={() => void exporting.run()}>
            {t("settings.export")}
          </Button>
          {confirming ? (
            <span
              className="settings-row"
              role="group"
              aria-label={t("settings.confirmDelete")}
              onKeyDown={(event) => {
                if (event.key === "Escape") setConfirming(false);
              }}
            >
              <span>{t("settings.confirmDelete")}</span>
              <Button
                className="settings-button settings-danger"
                pending={deleting.pending}
                onClick={() => void deleting.run()}
              >
                {t("settings.deleteYes")}
              </Button>
              {/* The safe answer takes the keyboard: deleting can't be undone. */}
              <button type="button" className="settings-button" autoFocus onClick={() => setConfirming(false)}>
                {t("settings.cancel")}
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="settings-button"
              autoFocus={confirming === false}
              onClick={() => setConfirming(true)}
            >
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
          <ActionButton className="settings-button" action={() => openLog().catch(fail)}>
            {t("settings.openLog")}
          </ActionButton>

        </div>
      </fieldset>
    </>
  );
}
