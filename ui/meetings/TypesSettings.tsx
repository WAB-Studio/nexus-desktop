import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  addMeetingType,
  deleteMeetingType,
  meetingTypes,
  renameMeetingType,
  type MeetingType,
} from "../api/meetingDirectory";
import { Discard } from "../window/Discard";
import "./Directory.css";
import { useRefusal } from "./refusal";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { Skeleton } from "../common/Skeleton";

type Run = (call: () => Promise<unknown>) => Promise<unknown>;

/** Settings › Labels › Types, as Meeting Transcriber's: what kind of meeting it was (#Demo), beside the projects. */
export function TypesSettings() {
  const { t } = useTranslation();
  const refusal = useRefusal();
  const [types, setTypes] = useState<MeetingType[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    meetingTypes().then(setTypes, (e) => {
      setTypes((now) => now ?? []);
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
    <section className="settings-group" aria-label={t("meetingsDirectory.types.title")}>
      <p className="settings-hint">{t("meetingsDirectory.types.help")}</p>
      <form
        className="settings-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) void adding.run(() => addMeetingType(name).then(() => setName("")));
        }}
      >
        <input
          className="settings-input"
          aria-label={t("meetingsDirectory.types.name")}
          placeholder={t("meetingsDirectory.types.name")}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button type="submit" className="settings-button" disabled={!name.trim()} pending={adding.pending}>
          {t("meetingsDirectory.types.add")}
        </Button>
      </form>
      {error && (
        <p role="alert" className="settings-error">
          {error}
        </p>
      )}
      {!types && <Skeleton shape="lines" count={4} />}
      {types?.length === 0 && <p className="settings-hint">{t("meetingsDirectory.types.empty")}</p>}
      <ul className="directory-list">
        {types?.map((type) => (
          <TypeRow key={type.id} type={type} types={types} run={run} />
        ))}
      </ul>
    </section>
  );
}

function TypeRow({ type, types, run }: { type: MeetingType; types: MeetingType[]; run: Run }) {
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(type.name);
  const renamingAction = useAction(run);
  const meetings = t("meetingsDirectory.meetings", { count: type.meetings });
  const same = types.find((other) => other.id !== type.id && other.name.toLowerCase() === name.trim().toLowerCase());

  return (
    <li className="directory-row">
      <div className="settings-row">
        <span>
          <strong>{`#${type.name}`}</strong>
          <span className="settings-hint">{` · ${meetings}`}</span>
        </span>
        <button
          type="button"
          className="row-button"
          onClick={() => {
            setRenaming(!renaming);
            setName(type.name);
          }}
        >
          {t("meetingsDirectory.rename")}
        </button>
        <Discard
          label={t("meetingsDirectory.delete")}
          ask={t("meetingsDirectory.types.deleteAsk", { name: type.name, meetings })}
          yes={t("meetingsDirectory.delete")}
          onYes={() => run(() => deleteMeetingType(type.id))}
        />
      </div>
      {renaming && (
        <form
          className="settings-row"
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
          <Button type="submit" className="settings-button" disabled={!name.trim()} pending={renamingAction.pending}>
            {t(same ? "meetingsDirectory.merge" : "meetingsDirectory.save")}
          </Button>

          {same && (
            <span className="settings-hint">
              {t("meetingsDirectory.types.mergeAsk", { name: same.name, meetings })}
            </span>
          )}
        </form>
      )}
    </li>
  );
}
