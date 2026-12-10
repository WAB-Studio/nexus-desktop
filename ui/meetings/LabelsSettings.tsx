import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  addMeetingLabel,
  deleteMeetingLabel,
  meetingLabels,
  moveMeetingLabel,
  renameMeetingLabel,
  type LabelNode,
} from "../api/meetingDirectory";
import { Discard } from "../window/Discard";
import "./Directory.css";
import { useRefusal } from "./refusal";

type Run = (call: () => Promise<unknown>) => void;

/** The deepest a label can hold another one (three levels). */
const DEEPEST_PARENT = 1;

/** Settings › Labels › Projects, as Meeting Transcriber's: the tree with its counts, edited in place. */
export function LabelsSettings() {
  const { t } = useTranslation();
  const refusal = useRefusal();
  const [tree, setTree] = useState<LabelNode[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = () => meetingLabels().then(setTree, (e) => setError(refusal(e)));
  useEffect(() => {
    load();
  }, []);
  const run: Run = (call) =>
    call().then(
      () => {
        setError(null);
        load();
      },
      (e) => setError(refusal(e)),
    );

  return (
    <section className="settings-group" aria-label={t("meetings.labels.projects")}>
      <h3>{t("meetings.labels.projects")}</h3>
      <p className="settings-hint">{t("meetingsDirectory.labels.help")}</p>
      <form
        className="settings-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) run(() => addMeetingLabel(null, name).then(() => setName("")));
        }}
      >
        <input
          className="settings-input"
          aria-label={t("meetingsDirectory.labels.name")}
          placeholder={t("meetingsDirectory.labels.name")}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className="settings-button" disabled={!name.trim()}>
          {t("meetingsDirectory.labels.addTop")}
        </button>
      </form>
      {error && (
        <p role="alert" className="settings-error">
          {error}
        </p>
      )}
      {tree.length === 0 && <p className="settings-hint">{t("meetings.labels.empty")}</p>}
      <ul className="directory-list">
        {tree.map((label) => (
          <LabelRow key={label.id} label={label} tree={tree} run={run} />
        ))}
      </ul>
    </section>
  );
}

function LabelRow({ label, tree, run }: { label: LabelNode; tree: LabelNode[]; run: Run }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"idle" | "add" | "rename" | "move">("idle");
  const [name, setName] = useState("");
  const [to, setTo] = useState("");
  const toggle = (next: typeof mode) => {
    setMode(mode === next ? "idle" : next);
    setName(next === "rename" ? label.name : "");
  };
  const meetings = t("meetingsDirectory.meetings", { count: label.meetings });
  // Anywhere but inside itself or where it already is; the core refuses what would go too deep.
  const places = tree.filter(
    (other) =>
      other.id !== label.id &&
      other.id !== label.parent_id &&
      !other.path.startsWith(`${label.path}/`) &&
      other.depth <= DEEPEST_PARENT,
  );
  const parent = to || null;
  const same = tree.find(
    (other) =>
      other.id !== label.id &&
      other.parent_id === parent &&
      other.name.toLowerCase() === label.name.toLowerCase(),
  );
  const where = tree.find((other) => other.id === parent)?.name ?? t("meetingsDirectory.labels.top");

  return (
    <li className="directory-row" data-depth={Math.min(label.depth, 2)}>
      <div className="settings-row">
        <span>
          <strong>{label.name}</strong>
          <span className="settings-hint">{` · ${meetings}`}</span>
        </span>
        {label.depth <= DEEPEST_PARENT && (
          <button type="button" className="row-button" onClick={() => toggle("add")}>
            {t("meetingsDirectory.labels.addInside")}
          </button>
        )}
        <button type="button" className="row-button" onClick={() => toggle("rename")}>
          {t("meetingsDirectory.rename")}
        </button>
        <button type="button" className="row-button" onClick={() => toggle("move")}>
          {t("meetingsDirectory.labels.move")}
        </button>
        <Discard
          label={t("meetingsDirectory.delete")}
          ask={t(label.inside ? "meetingsDirectory.labels.deleteWithInside" : "meetingsDirectory.labels.deleteAsk", {
            name: label.name,
            count: label.inside,
            meetings,
          })}
          yes={t("meetingsDirectory.delete")}
          onYes={() => run(() => deleteMeetingLabel(label.id))}
        />
      </div>
      {(mode === "add" || mode === "rename") && (
        <form
          className="settings-row"
          onSubmit={(event) => {
            event.preventDefault();
            const call = mode === "add" ? addMeetingLabel(label.id, name) : renameMeetingLabel(label.id, name);
            run(() => call.then(() => setMode("idle")));
          }}
        >
          <input
            className="settings-input"
            autoFocus
            aria-label={t(mode === "add" ? "meetingsDirectory.labels.nameInside" : "meetingsDirectory.labels.newName", {
              name: label.name,
            })}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" className="settings-button" disabled={!name.trim()}>
            {t(mode === "add" ? "meetingsDirectory.labels.add" : "meetingsDirectory.save")}
          </button>
        </form>
      )}
      {mode === "move" && (
        <div className="settings-row">
          <select
            className="settings-input"
            aria-label={t("meetingsDirectory.labels.moveTo", { name: label.name })}
            value={to}
            onChange={(event) => setTo(event.target.value)}
          >
            {label.parent_id && <option value="">{t("meetingsDirectory.labels.top")}</option>}
            {!label.parent_id && <option value="">{t("meetingsDirectory.labels.moveTo", { name: label.name })}</option>}
            {places.map((place) => (
              <option key={place.id} value={place.id}>
                {place.path.split("/").join(" › ")}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="settings-button"
            disabled={!label.parent_id && !to}
            onClick={() => run(() => moveMeetingLabel(label.id, parent).then(() => setMode("idle")))}
          >
            {t(same ? "meetingsDirectory.merge" : "meetingsDirectory.labels.move")}
          </button>
          {same && (
            <span className="settings-hint">
              {t("meetingsDirectory.labels.mergeAsk", { name: same.name, where, meetings })}
            </span>
          )}
        </div>
      )}
    </li>
  );
}
