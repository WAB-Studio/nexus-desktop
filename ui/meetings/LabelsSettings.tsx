import addIcon from "@fluentui/svg-icons/icons/add_20_regular.svg?raw";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  addMeetingLabel,
  deleteMeetingLabel,
  meetingLabels,
  moveMeetingLabel,
  renameMeetingLabel,
  type LabelNode,
} from "../api/meetingDirectory";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { ClassRow, ClassesSection } from "./ClassesSection";
import { useDirectoryList, type Run } from "./directoryData";
import { MoreMenu } from "./MoreMenu";
import { Picker } from "../common/Picker";
import { TypesSection } from "./TypesSection";
import { Icon } from "../common/Icon";

/** The deepest a label can hold another one (three levels). */
const DEEPEST_PARENT = 1;

/** The labels of Meetings settings › People and labels, as Meeting Transcriber's: the projects tree with its counts, then the flat types. */
export function LabelsSettings() {
  return (
    <div className="classes-page">
      <ProjectsSection />
      <TypesSection />
    </div>
  );
}

function ProjectsSection() {
  const { t } = useTranslation();
  const { list: tree, error, run } = useDirectoryList(meetingLabels);
  const rows = (parent: string | null) =>
    tree
      ?.filter((label) => label.parent_id === parent)
      .map((label) => <ProjectRow key={label.id} label={label} tree={tree} run={run} rows={rows} />);

  return (
    <ClassesSection
      title={t("meetingsDirectory.labels.title")}
      addLabel={t("meetingsDirectory.labels.addTop")}
      placeholder={t("meetingsDirectory.labels.name")}
      empty={t("meetings.labels.empty")}
      onAdd={(name) => addMeetingLabel(null, name)}
      run={run}
      error={error}
      loading={!tree}
    >
      {tree?.length ? rows(null) : null}
    </ClassesSection>
  );
}

type RowProps = {
  label: LabelNode;
  tree: LabelNode[];
  run: Run;
  rows: (parent: string) => ReactNode;
};

function ProjectRow({ label, tree, run, rows }: RowProps) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"idle" | "add" | "rename" | "move">("idle");
  const [name, setName] = useState("");
  const [to, setTo] = useState("");
  const acting = useAction(run);
  const open = (next: typeof mode) => {
    setMode(next);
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
      other.id !== label.id && other.parent_id === parent && other.name.toLowerCase() === label.name.toLowerCase(),
  );
  const where = tree.find((other) => other.id === parent)?.name ?? t("meetingsDirectory.labels.top");
  const inside = tree.some((other) => other.parent_id === label.id);
  const addInside = t("meetingsDirectory.labels.addInsideOf", { name: label.name });

  const actions = (
    <>
      {label.depth <= DEEPEST_PARENT && (
        <button
          type="button"
          className="meetings-icon-button classes-plus"
          aria-label={addInside}
          title={addInside}
          onClick={() => open("add")}
        >
          <Icon svg={addIcon} />
        </button>
      )}
      <MoreMenu
        label={t("meetingsDirectory.actionsOf", { name: label.name })}
        items={[
          { label: t("meetingsDirectory.rename"), onSelect: () => open("rename") },
          { label: t("meetingsDirectory.labels.move"), onSelect: () => open("move") },
          {
            label: t("meetingsDirectory.delete"),
            onSelect: () => run(() => deleteMeetingLabel(label.id)),
            danger: true,
            confirm: {
              ask: t(label.inside ? "meetingsDirectory.labels.deleteWithInside" : "meetingsDirectory.labels.deleteAsk", {
                name: label.name,
                count: label.inside,
                meetings,
              }),
              yes: t("meetingsDirectory.delete"),
            },
          },
        ]}
      />
    </>
  );
  const close = (event: KeyboardEvent) => event.key === "Escape" && setMode("idle");

  const below =
    mode === "add" || mode === "rename" ? (
      <form
        className="classes-form"
        onKeyDown={close}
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
          placeholder={mode === "add" ? t("meetingsDirectory.labels.nameInside", { name: label.name }) : undefined}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" className="row-button" disabled={!name.trim()} pending={acting.pending}>
          {t(mode === "add" ? "meetingsDirectory.labels.add" : "meetingsDirectory.save")}
        </Button>
        <button type="button" className="row-button" onClick={() => setMode("idle")}>
          {t("window.cancel")}
        </button>
      </form>
    ) : mode === "move" ? (
      <div className="classes-form" onKeyDown={close}>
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
          className="row-button"
          disabled={!label.parent_id && !to}
          pending={acting.pending}
          onClick={() => void acting.run(() => moveMeetingLabel(label.id, parent).then(() => setMode("idle")))}
        >
          {t(same ? "meetingsDirectory.merge" : "meetingsDirectory.labels.move")}
        </Button>
        <button type="button" className="row-button" onClick={() => setMode("idle")}>
          {t("window.cancel")}
        </button>
        {same && (
          <span className="classes-hint">{t("meetingsDirectory.labels.mergeAsk", { name: same.name, where, meetings })}</span>
        )}
      </div>
    ) : null;

  return (
    <ClassRow name={label.name} count={meetings} actions={actions} below={below}>
      {inside ? rows(label.id) : null}
    </ClassRow>
  );
}
