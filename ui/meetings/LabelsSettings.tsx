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
import { Picker } from "./Picker";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { Skeleton } from "../common/Skeleton";

type Run = (call: () => Promise<unknown>) => Promise<unknown>;

/** The deepest a label can hold another one (three levels). */
const DEEPEST_PARENT = 1;

/** Settings › Labels › Projects, as Meeting Transcriber's: the tree with its counts, edited in place. */
export function LabelsSettings() {
  const { t } = useTranslation();
  const refusal = useRefusal();
  const [tree, setTree] = useState<LabelNode[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    meetingLabels().then(setTree, (e) => {
      setTree((now) => now ?? []);
      setError(refusal(e));
    });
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
  const adding = useAction(run);

  return (
    <section className="settings-group" aria-label={t("meetings.labels.title")}>
      <p className="settings-hint">{t("meetingsDirectory.labels.help")}</p>
      <form
        className="settings-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) void adding.run(() => addMeetingLabel(null, name).then(() => setName("")));
        }}
      >
        <input
          className="settings-input"
          aria-label={t("meetingsDirectory.labels.name")}
          placeholder={t("meetingsDirectory.labels.name")}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" className="settings-button" disabled={!name.trim()} pending={adding.pending}>
          {t("meetingsDirectory.labels.addTop")}
        </Button>
      </form>
      {error && (
        <p role="alert" className="settings-error">
          {error}
        </p>
      )}
      {!tree && <Skeleton shape="lines" count={4} />}
      {tree?.length === 0 && <p className="settings-hint">{t("meetings.labels.empty")}</p>}
      <ul className="directory-list">
        {tree?.map((label) => (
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
  const acting = useAction(run);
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
            void acting.run(() =>
              (mode === "add" ? addMeetingLabel(label.id, name) : renameMeetingLabel(label.id, name)).then(() =>
                setMode("idle"),
              ),
            );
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
          <Button type="submit" className="settings-button" disabled={!name.trim()} pending={acting.pending}>
            {t(mode === "add" ? "meetingsDirectory.labels.add" : "meetingsDirectory.save")}
          </Button>
        </form>
      )}
      {mode === "move" && (
        <div className="settings-row">
          <Picker
            label={t("meetingsDirectory.labels.moveTo", { name: label.name })}
            value={to}
            onChange={setTo}
            choices={[
              {
                value: "",
                label: label.parent_id
                  ? t("meetingsDirectory.labels.top")
                  : t("meetingsDirectory.labels.moveTo", { name: label.name }),
              },
              ...places.map((place) => ({ value: place.id, label: place.path.split("/").join(" › ") })),
            ]}
          />
          <Button
            className="settings-button"
            disabled={!label.parent_id && !to}
            pending={acting.pending}
            onClick={() => void acting.run(() => moveMeetingLabel(label.id, parent).then(() => setMode("idle")))}
          >
            {t(same ? "meetingsDirectory.merge" : "meetingsDirectory.labels.move")}
          </Button>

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
