import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../../api/errors";
import { meetingLabels, type LabelNode } from "../../api/meetingDirectory";
import type { PastMeeting } from "../../api/meetings";
import {
  deleteMeetingCorrection,
  meetingCorrections,
  saveMeetingCorrection,
  type Correction,
  type CorrectionScope,
} from "../../api/meetingsSettings";
import { Picker } from "../Picker";
import { ActionButton, Button } from "../../common/Button";
import { useAction } from "../../common/useAction";
import { Skeleton } from "../../common/Skeleton";

const blank = (): Correction => ({
  id: crypto.randomUUID(),
  wrong: "",
  right: "",
  match_mode: "ignore_case",
  scope: { kind: "everywhere" },
});

// A scope as one select value: `everywhere`, `label:<path>` or `meeting:<id>`.
const scopeKey = (scope: CorrectionScope) =>
  scope.kind === "everywhere" ? "everywhere" : scope.kind === "label" ? `label:${scope.path}` : `meeting:${scope.id}`;
const scopeOf = (key: string): CorrectionScope => {
  if (key.startsWith("label:")) return { kind: "label", path: key.slice(6) };
  if (key.startsWith("meeting:")) return { kind: "meeting", id: key.slice(8) };
  return { kind: "everywhere" };
};

/** Settings › Meetings › Corrections, as Meeting Transcriber's: words that come out wrong, how they are written and
 * where; applied to transcripts and summaries each time they are shown. */
export function Corrections({ past }: { past: PastMeeting[] }) {
  const { t } = useTranslation();
  const [list, setList] = useState<Correction[] | null>(null);
  const [editing, setEditing] = useState<Correction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () =>
    meetingCorrections().then(setList, (e) => {
      setList((now) => now ?? []);
      setError(errorCode(e));
    });
  useEffect(() => {
    load();
  }, []);
  const run = (call: () => Promise<unknown>) =>
    call().then(
      () => {
        setError(null);
        setEditing(null);
        load();
      },
      (e) => setError(errorCode(e)),
    );
  const saving = useAction(run);
  const where = (scope: CorrectionScope) =>
    scope.kind === "everywhere"
      ? t("meetingsSettings.corrections.everywhere")
      : scope.kind === "label"
        ? `#${scope.path}`
        : t("meetingsSettings.corrections.inMeeting", { title: scope.title || t("meetingsSettings.untitled") });

  return (
    <section className="settings-group" aria-label={t("meetingsSettings.pages.corrections")}>
      <h2>{t("meetingsSettings.corrections.title")}</h2>
      <p className="settings-hint">{t("meetingsSettings.corrections.help")}</p>
      {error && (
        <p role="alert" className="settings-error">
          {t(`meetingsSettings.errors.${error}`, { defaultValue: t("meetingsSettings.errors.failed") })}
        </p>
      )}
      {!list && <Skeleton shape="lines" count={3} />}
      {list?.length === 0 && !editing && <p className="settings-hint">{t("meetingsSettings.corrections.empty")}</p>}
      <ul className="meetings-settings-list">
        {list?.map((c) => (
          <li key={c.id} className="settings-row">
            <span>
              <s>{c.wrong}</s> → <strong>{c.right}</strong>
              <span className="settings-hint">
                {" · "}
                {where(c.scope)} · {t(`meetingsSettings.corrections.modes.${c.match_mode}`)}
              </span>
            </span>
            <button type="button" className="settings-button" onClick={() => setEditing(c)}>
              {t("meetingsSettings.edit")}
            </button>
            <ActionButton className="settings-button" action={() => run(() => deleteMeetingCorrection(c.id))}>
              {t("meetingsSettings.delete")}
            </ActionButton>
          </li>
        ))}
      </ul>
      {editing ? (
        <Editor
          correction={editing}
          past={past}
          onChange={setEditing}
          saving={saving.pending}
          onSave={() => void saving.run(() => saveMeetingCorrection(editing))}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <div className="settings-row">
          <button type="button" className="settings-button" onClick={() => setEditing(blank())}>
            {t("meetingsSettings.corrections.add")}
          </button>
        </div>
      )}
    </section>
  );
}

function Editor(props: {
  correction: Correction;
  past: PastMeeting[];
  onChange: (c: Correction) => void;
  onSave: () => void;
  saving: boolean;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { correction: c, onChange } = props;
  // The labels tree of Settings › Meetings › Labels, so a label no meeting has yet can be chosen.
  const [labels, setLabels] = useState<LabelNode[]>([]);
  useEffect(() => {
    meetingLabels().then(setLabels, () => {});
  }, []);
  const ready = c.wrong.trim() !== "" && c.right.trim() !== "";
  return (
    <form
      className="meetings-settings-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) props.onSave();
      }}
    >
      <label className="settings-field">
        {t("meetingsSettings.corrections.wrong")}
        <input
          className="settings-input"
          autoFocus
          value={c.wrong}
          onChange={(e) => onChange({ ...c, wrong: e.target.value })}
        />
      </label>
      <label className="settings-field">
        {t("meetingsSettings.corrections.right")}
        <input className="settings-input" value={c.right} onChange={(e) => onChange({ ...c, right: e.target.value })} />
      </label>
      <label className="settings-field">
        {t("meetingsSettings.corrections.where")}
        <Picker
          label={t("meetingsSettings.corrections.where")}
          value={scopeKey(c.scope)}
          onChange={(value) => onChange({ ...c, scope: scopeOf(value) })}
          choices={[
            { value: "everywhere", label: t("meetingsSettings.corrections.everywhere") },
            ...labels.map((label) => ({ value: `label:${label.path}`, label: `#${label.path}` })),
            ...props.past.map((m) => ({
              value: `meeting:${m.id}`,
              label: t("meetingsSettings.corrections.inMeeting", { title: m.title || t("meetingsSettings.untitled") }),
            })),
          ]}
        />
      </label>
      <label className="settings-field">
        {t("meetingsSettings.corrections.match")}
        <Picker
          label={t("meetingsSettings.corrections.match")}
          value={c.match_mode}
          onChange={(value) => onChange({ ...c, match_mode: value as Correction["match_mode"] })}
          choices={(["ignore_case", "exact"] as const).map((m) => ({
            value: m,
            label: t(`meetingsSettings.corrections.modes.${m}`),
          }))}
        />
      </label>
      <div className="settings-row">
        <Button type="submit" className="settings-button" disabled={!ready} pending={props.saving}>
          {t("meetingsSettings.save")}
        </Button>

        <button type="button" className="settings-button" onClick={props.onCancel}>
          {t("meetingsSettings.cancel")}
        </button>
      </div>
    </form>
  );
}
