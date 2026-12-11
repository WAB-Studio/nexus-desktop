import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../../api/errors";
import {
  exportMeetings,
  freeMeetingsAudio,
  meetingsStorage,
  openMeetingsFolder,
  type ExportKinds,
  type Freed,
  type MeetingsUsage,
} from "../../api/meetingsSettings";
import { PageError } from "./Error";
import { Picker } from "../Picker";
import { ActionButton, Button } from "../../common/Button";
import { useAction } from "../../common/useAction";
import { Skeleton } from "../../common/Skeleton";

const KINDS = ["audio", "transcripts", "summaries", "corrections"] as const;
const AGES = [30, 90, 180, 365];

/** Settings › Meetings › Storage, as Meeting Transcriber's: where the meetings are and how much they take, an
 * export to a folder, and freeing space by deleting old recordings (their transcript and summary stay). */
export function Storage() {
  const { t, i18n } = useTranslation();
  const [usage, setUsage] = useState<MeetingsUsage | null>(null);
  const [kinds, setKinds] = useState<ExportKinds>({ audio: true, transcripts: true, summaries: true, corrections: true });
  const [exported, setExported] = useState<string | null>(null);
  const [days, setDays] = useState(AGES[1]);
  const [preview, setPreview] = useState<Freed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const size = (bytes: number) =>
    t("meetingsSettings.storage.mb", { mb: (bytes / 1_048_576).toLocaleString(i18n.language, { maximumFractionDigits: 1 }) });
  const load = () => meetingsStorage().then(setUsage, (e) => setError(errorCode(e)));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    setPreview(null);
    freeMeetingsAudio(days, true).then(setPreview, () => {});
  }, [days]);
  const ok = () => setError(null);
  const fail = (e: unknown) => setError(errorCode(e));
  const exporting = useAction(() =>
    exportMeetings(kinds).then((folder) => {
      ok();
      if (folder) setExported(folder);
    }, fail),
  );
  const freeing = useAction(() =>
    freeMeetingsAudio(days, false).then(() => {
      ok();
      load();
      freeMeetingsAudio(days, true).then(setPreview, () => {});
    }, fail),
  );
  const busy = exporting.pending || freeing.pending;

  return (
    <>
      <section className="settings-group" aria-label={t("meetingsSettings.pages.storage")}>
        <h2>{t("meetingsSettings.storage.title")}</h2>
        <PageError code={error} />
        {!usage && !error && <Skeleton shape="lines" count={2} />}
        {usage && (
          <>
            <code>{usage.folder}</code>
            <p className="settings-hint">
              {t("meetingsSettings.storage.usage", {
                count: usage.meetings,
                size: size(usage.bytes),
                audio: size(usage.audioBytes),
              })}
            </p>
            <p className="settings-hint">{t("meetingsSettings.storage.fixed")}</p>
          </>
        )}
        <div className="settings-row">
          <ActionButton className="settings-button" action={() => openMeetingsFolder().catch(fail)}>
            {t("meetingsSettings.storage.open")}
          </ActionButton>
        </div>
      </section>
      <section className="settings-group" aria-label={t("meetingsSettings.storage.export")}>
        <h2>{t("meetingsSettings.storage.export")}</h2>
        {KINDS.map((kind) => (
          <label key={kind} className="settings-check">
            <input
              type="checkbox"
              checked={kinds[kind]}
              onChange={(e) => setKinds({ ...kinds, [kind]: e.target.checked })}
            />
            {t(`meetingsSettings.storage.kinds.${kind}`)}
          </label>
        ))}
        <div className="settings-row">
          <Button
            className="settings-button"
            disabled={busy || !KINDS.some((kind) => kinds[kind])}
            pending={exporting.pending}
            onClick={() => void exporting.run()}
          >
            {t("meetingsSettings.storage.exportTo")}
          </Button>
        </div>
        {exported && (
          <p role="status" className="settings-hint">
            {t("meetingsSettings.storage.exported", { folder: exported })}
          </p>
        )}
      </section>
      <section className="settings-group" aria-label={t("meetingsSettings.storage.free")}>
        <h2>{t("meetingsSettings.storage.free")}</h2>
        <p className="settings-hint">{t("meetingsSettings.storage.freeHelp")}</p>
        <label className="settings-field">
          {t("meetingsSettings.storage.olderThan")}
          <Picker
            label={t("meetingsSettings.storage.olderThan")}
            value={String(days)}
            onChange={(value) => setDays(Number(value))}
            choices={AGES.map((age) => ({ value: String(age), label: t("meetingsSettings.storage.days", { count: age }) }))}
          />
        </label>
        <div className="settings-row">
          <span className="settings-hint">
            {preview && t("meetingsSettings.storage.wouldFree", { count: preview.meetings, size: size(preview.bytes) })}
          </span>
          <Button
            className="settings-button settings-danger"
            disabled={busy || !preview || preview.meetings === 0}
            pending={freeing.pending}
            onClick={() => void freeing.run()}
          >
            {t("meetingsSettings.storage.deleteAudio")}
          </Button>

        </div>
      </section>
    </>
  );
}
