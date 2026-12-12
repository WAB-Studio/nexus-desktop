import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  backupActivate,
  backupConfirm,
  backupCopies,
  backupRestore,
  type BackupCopy,
  type BackupPhrase,
  type BackupStatus,
} from "../api/backup";
import { errorCode } from "../api/errors";
import { Button } from "../common/Button";
import { Copy } from "../common/Copy";
import { formatDay, splitMoment } from "../common/dates";
import { Picker } from "../common/Picker";
import { useAction } from "../common/useAction";
import i18n from "../i18n";
import { megabytes } from "./Data";

/** An ISO instant as the app writes a day and its time. */
export const moment = (iso: string, locale: string) => {
  const [day, time] = splitMoment(Date.parse(iso));
  return `${formatDay(day, locale)} ${time}`;
};

/** The error code's text, or the generic one. */
export const backupError = (code: string) =>
  i18n.t(`backup.errors.${code}`, { defaultValue: i18n.t("backup.errors.failed") });

/** A modal dialog: its title, the content, the error line and Close. Esc closes it. */
function Frame(props: { title: string; error: string | null; onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal?.(), []);
  return (
    <dialog ref={dialog} className="backup-dialog" aria-label={props.title} onClose={props.onClose}>
      <h2>{props.title}</h2>
      {props.children}
      {props.error && (
        <p role="alert" className="settings-error">
          {backupError(props.error)}
        </p>
      )}
      <div className="settings-row">
        <button
          type="button"
          className="settings-button"
          onClick={() => (dialog.current?.close ? dialog.current.close() : props.onClose())}
        >
          {t("backup.close")}
        </button>
      </div>
    </dialog>
  );
}

/** Turn on and Change phrase: the 24 words, then three of them typed back; the core checks them. */
export function PhraseDialog({ onDone, onClose }: { onDone: (status: BackupStatus) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [phrase, setPhrase] = useState<BackupPhrase | null>(null);
  const [checking, setChecking] = useState(false);
  const [words, setWords] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const id = useId();

  useEffect(() => {
    let current = true;
    backupActivate().then(
      (next) => {
        if (!current) return;
        setPhrase(next);
        setWords(next.check.map(() => ""));
      },
      (e) => current && setLoadError(errorCode(e)),
    );
    return () => {
      current = false;
    };
  }, []);

  const confirming = useAction(async () => {
    onDone(await backupConfirm(words.map((word) => word.trim())));
    onClose();
  });
  const confirm = (event: FormEvent) => {
    event.preventDefault();
    void confirming.run();
  };
  const error = confirming.error ? errorCode(confirming.error) : loadError;

  return (
    <Frame title={t("backup.phrase")} error={error} onClose={onClose}>
      {phrase && !checking && (
        <>
          <ol className="backup-words">
            {phrase.phrase.map((word, index) => (
              <li key={index}>
                <span className="backup-word-number">{index + 1}</span>
                <span>{word}</span>
              </li>
            ))}
          </ol>
          <div className="settings-row">
            <Copy text={phrase.phrase.join(" ")} />
            <button type="button" className="settings-button button-primary" onClick={() => setChecking(true)}>
              {t("backup.next")}
            </button>
          </div>
        </>
      )}
      {phrase && checking && (
        <form className="backup-check" onSubmit={confirm}>
          {phrase.check.map((position, index) => (
            <span key={position} className="settings-field">
              <label htmlFor={`${id}-${position}`}>{t("backup.word", { position })}</label>
              <input
                id={`${id}-${position}`}
                className="settings-input"
                autoComplete="off"
                spellCheck={false}
                autoFocus={index === 0}
                value={words[index] ?? ""}
                onChange={(event) =>
                  setWords((typed) => typed.map((word, at) => (at === index ? event.target.value : word)))
                }
              />
            </span>
          ))}
          <Button
            type="submit"
            className="settings-button button-primary"
            disabled={words.some((word) => !word.trim())}
            pending={confirming.pending}
          >
            {t("backup.confirm")}
          </Button>
        </form>
      )}
    </Frame>
  );
}

/** A copy from Drive and the recovery phrase; asks before replacing this PC's data. On success the app restarts. */
export function RestoreDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [copies, setCopies] = useState<BackupCopy[] | null>(null);
  const [chosen, setChosen] = useState("");
  const [phrase, setPhrase] = useState("");
  // `null` until Restore is first pressed; back to `false`, Restore takes the keyboard again (RNF-16).
  const [asking, setAsking] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const copyId = useId();
  const phraseId = useId();

  useEffect(() => {
    backupCopies().then(
      (list) => {
        setCopies(list);
        setChosen(list[0]?.id ?? "");
      },
      (e) => setLoadError(errorCode(e)),
    );
  }, []);

  const restoring = useAction(() => backupRestore(chosen, phrase.trim()));
  const restore = () => void restoring.run().then(() => setAsking(false));
  const error = restoring.error ? errorCode(restoring.error) : loadError;
  const copy = copies?.find((each) => each.id === chosen);
  const ask = copy ? t("backup.confirmRestore", { date: moment(copy.date, i18n.language) }) : "";

  return (
    <Frame title={t("backup.restoreFrom")} error={error} onClose={onClose}>
      {copies?.length === 0 && <p>{t("backup.noCopies")}</p>}
      {copies && copies.length > 0 && (
        <div className="backup-check">
          <span className="settings-field">
            <label htmlFor={copyId}>{t("backup.copy")}</label>
            <Picker
              id={copyId}
              label={t("backup.copy")}
              value={chosen}
              disabled={restoring.pending}
              onChange={setChosen}
              choices={copies.map((each) => ({
                value: each.id,
                label: t("backup.copyChoice", {
                  date: moment(each.date, i18n.language),
                  size: megabytes(each.size, i18n.language),
                }),
              }))}
            />
          </span>
          <span className="settings-field">
            <label htmlFor={phraseId}>{t("backup.phrase")}</label>
            <textarea
              id={phraseId}
              className="settings-input backup-phrase"
              rows={3}
              autoComplete="off"
              spellCheck={false}
              disabled={restoring.pending}
              value={phrase}
              onChange={(event) => setPhrase(event.target.value)}
            />
          </span>
          {asking ? (
            <span
              className="settings-row"
              role="group"
              aria-label={ask}
              onKeyDown={(event) => {
                // Esc answers the question, not the dialog.
                if (event.key === "Escape") {
                  event.preventDefault();
                  setAsking(false);
                }
              }}
            >
              <span>{ask}</span>
              <Button className="settings-button settings-danger" pending={restoring.pending} onClick={restore}>
                {t("backup.restoreYes")}
              </Button>
              {/* The safe answer takes the keyboard: restoring replaces everything on this PC. */}
              <button type="button" className="settings-button" autoFocus onClick={() => setAsking(false)}>
                {t("backup.cancel")}
              </button>
            </span>
          ) : (
            <div className="settings-row">
              <button
                type="button"
                className="settings-button button-primary"
                autoFocus={asking === false}
                disabled={!chosen || !phrase.trim()}
                onClick={() => setAsking(true)}
              >
                {t("backup.restore")}
              </button>
            </div>
          )}
        </div>
      )}
    </Frame>
  );
}
