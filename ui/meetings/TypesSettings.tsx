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

type Run = (call: () => Promise<unknown>) => void;

/** Settings › Labels › Types, as Meeting Transcriber's: what kind of meeting it was (#Demo), beside the projects. */
export function TypesSettings() {
  const { t } = useTranslation();
  const refusal = useRefusal();
  const [types, setTypes] = useState<MeetingType[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = () => meetingTypes().then(setTypes, (e) => setError(refusal(e)));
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
    <section className="settings-group" aria-label={t("meetingsDirectory.types.title")}>
      <h3>{t("meetingsDirectory.types.title")}</h3>
      <p className="settings-hint">{t("meetingsDirectory.types.help")}</p>
      <form
        className="settings-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) run(() => addMeetingType(name).then(() => setName("")));
        }}
      >
        <input
          className="settings-input"
          aria-label={t("meetingsDirectory.types.name")}
          placeholder={t("meetingsDirectory.types.name")}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className="settings-button" disabled={!name.trim()}>
          {t("meetingsDirectory.types.add")}
        </button>
      </form>
      {error && (
        <p role="alert" className="settings-error">
          {error}
        </p>
      )}
      {types.length === 0 && <p className="settings-hint">{t("meetingsDirectory.types.empty")}</p>}
      <ul className="directory-list">
        {types.map((type) => (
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
            run(() => renameMeetingType(type.id, name).then(() => setRenaming(false)));
          }}
        >
          <input
            className="settings-input"
            autoFocus
            aria-label={t("meetingsDirectory.types.newName", { name: type.name })}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" className="settings-button" disabled={!name.trim()}>
            {t(same ? "meetingsDirectory.merge" : "meetingsDirectory.save")}
          </button>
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
