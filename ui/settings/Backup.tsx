import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import {
  backupConnect,
  backupDisconnect,
  backupNow,
  backupSetAudio,
  backupStatus,
  onBackupChanged,
  type BackupStatus,
} from "../api/backup";
import { Button } from "../common/Button";
import { Switch } from "../common/Switch";
import { useAction } from "../common/useAction";
import { backupError, moment, PhraseDialog, RestoreDialog } from "./BackupDialogs";
import { megabytes } from "./Data";
import "./backup.css";

/** RF-66: an encrypted copy of Nexus's local data in the person's own Google Drive. */
export function Backup() {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [dialog, setDialog] = useState<"phrase" | "restore" | null>(null);
  const action = useAction(async (call: () => Promise<BackupStatus | void>) => {
    const next = await call();
    if (next) setStatus(next);
  });
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    backupStatus().then(setStatus, (e) => setLoadError(errorCode(e)));
    const stop = onBackupChanged(setStatus);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);

  const run = (call: () => Promise<BackupStatus | void>) => void action.run(call);
  const restore = () =>
    void action.run(async () => {
      if (!status?.connected) setStatus(await backupConnect());
      setDialog("restore");
    });
  const error = action.error ? errorCode(action.error) : loadError;
  const busy = action.pending;

  return (
    <fieldset className="settings-group">
      <legend>{t("backup.title")}</legend>
      {status?.account && <p>{status.account}</p>}
      {status?.connected && status.active && (
        <>
          <dl className="backup-facts">
            <dt>{t("backup.last")}</dt>
            <dd>{status.last ? moment(status.last, i18n.language) : t("backup.never")}</dd>
            {status.size !== null && (
              <>
                <dt>{t("backup.space")}</dt>
                <dd>{megabytes(status.size, i18n.language)}</dd>
              </>
            )}
          </dl>
          <Switch
            label={t("backup.audio")}
            checked={status.audio}
            disabled={busy}
            onChange={(on) => run(() => backupSetAudio(on))}
          />
          {status.error && (
            <div className="settings-row">
              <p role="alert" className="settings-error">
                {backupError(status.error)}
              </p>
              <Button className="settings-button" disabled={busy || status.running} onClick={() => run(backupNow)}>
                {t("backup.retry")}
              </Button>
            </div>
          )}
        </>
      )}
      {status && (
        <div className="settings-row">
          {!status.connected && (
            <Button className="settings-button button-primary" disabled={busy} onClick={() => run(backupConnect)}>
              {t("backup.connect")}
            </Button>
          )}
          {status.connected && !status.active && (
            <Button className="settings-button button-primary" disabled={busy} onClick={() => setDialog("phrase")}>
              {t("backup.turnOn")}
            </Button>
          )}
          {status.connected && status.active && (
            <>
              <Button
                className="settings-button button-primary"
                disabled={busy}
                pending={status.running}
                onClick={() => run(backupNow)}
              >
                {t("backup.now")}
              </Button>
              <Button className="settings-button" disabled={busy} onClick={() => setDialog("phrase")}>
                {t("backup.changePhrase")}
              </Button>
            </>
          )}
          <Button className="settings-button" disabled={busy} onClick={restore}>
            {t("backup.restoreFrom")}
          </Button>
          {status.connected && (
            <Button className="settings-button" disabled={busy} onClick={() => run(backupDisconnect)}>
              {t("backup.disconnect")}
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="settings-error">
          {backupError(error)}
        </p>
      )}
      {dialog === "phrase" && <PhraseDialog onDone={setStatus} onClose={() => setDialog(null)} />}
      {dialog === "restore" && <RestoreDialog onClose={() => setDialog(null)} />}
    </fieldset>
  );
}
