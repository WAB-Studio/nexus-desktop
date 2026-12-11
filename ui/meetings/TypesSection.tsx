import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  addMeetingType,
  deleteMeetingType,
  meetingTypes,
  renameMeetingType,
  type MeetingType,
} from "../api/meetingDirectory";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { ClassRow, ClassesSection } from "./ClassesSection";
import { useDirectoryList, type Run } from "./directoryData";
import { MoreMenu } from "./MoreMenu";

/** Settings › Labels › Types, as Meeting Transcriber's: what kind of meeting it was (#Demo), beside the projects. */
export function TypesSection() {
  const { t } = useTranslation();
  const { list: types, error, run } = useDirectoryList(meetingTypes);

  return (
    <ClassesSection
      title={t("meetingsDirectory.types.title")}
      hint={t("meetingsDirectory.types.help")}
      addLabel={t("meetingsDirectory.types.add")}
      placeholder={t("meetingsDirectory.types.name")}
      empty={t("meetingsDirectory.types.empty")}
      onAdd={addMeetingType}
      run={run}
      error={error}
      loading={!types}
    >
      {types?.length ? types.map((type) => <TypeRow key={type.id} type={type} types={types} run={run} />) : null}
    </ClassesSection>
  );
}

function TypeRow({ type, types, run }: { type: MeetingType; types: MeetingType[]; run: Run }) {
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(type.name);
  const renamingAction = useAction(run);
  const meetings = t("meetingsDirectory.meetings", { count: type.meetings });
  const same = types.find((other) => other.id !== type.id && other.name.toLowerCase() === name.trim().toLowerCase());

  const actions = (
    <MoreMenu
      label={t("meetingsDirectory.actionsOf", { name: `#${type.name}` })}
      items={[
        {
          label: t("meetingsDirectory.rename"),
          onSelect: () => {
            setRenaming(true);
            setName(type.name);
          },
        },
        {
          label: t("meetingsDirectory.delete"),
          onSelect: () => run(() => deleteMeetingType(type.id)),
          confirm: { ask: t("meetingsDirectory.types.deleteAsk", { name: type.name, meetings }), yes: t("meetingsDirectory.delete") },
        },
      ]}
    />
  );
  const below = renaming && (
    <form
      className="classes-form"
      onKeyDown={(event) => event.key === "Escape" && setRenaming(false)}
      onSubmit={(event) => {
        event.preventDefault();
        void renamingAction.run(() => renameMeetingType(type.id, name).then(() => setRenaming(false)));
      }}
    >
      <input
        className="settings-input"
        autoFocus
        aria-label={t("meetingsDirectory.types.newName", { name: type.name })}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit" className="row-button" disabled={!name.trim()} pending={renamingAction.pending}>
        {t(same ? "meetingsDirectory.merge" : "meetingsDirectory.save")}
      </Button>
      <button type="button" className="row-button" onClick={() => setRenaming(false)}>
        {t("window.cancel")}
      </button>
      {same && <span className="classes-hint">{t("meetingsDirectory.types.mergeAsk", { name: same.name, meetings })}</span>}
    </form>
  );

  return <ClassRow name={`#${type.name}`} count={meetings} actions={actions} below={below} />;
}
