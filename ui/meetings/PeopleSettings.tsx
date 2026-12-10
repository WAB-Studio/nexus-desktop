import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  addMeetingPerson,
  deleteMeetingPerson,
  meetingPeople,
  mergeMeetingPeople,
  renameMeetingPerson,
  setMeetingMe,
  setMeetingPersonLabels,
  type Person,
} from "../api/meetingDirectory";
import { Discard } from "../window/Discard";
import "./Directory.css";
import { LabelsDialog } from "./LabelsPicker";
import { useRefusal } from "./refusal";

type Run = (call: () => Promise<unknown>) => void;

/** Settings › People, as Meeting Transcriber's: everybody named in "Who is who", me first. */
export function PeopleSettings() {
  const { t } = useTranslation();
  const refusal = useRefusal();
  const [people, setPeople] = useState<Person[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = () => meetingPeople().then(setPeople, (e) => setError(refusal(e)));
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
    <section className="settings-group" aria-label={t("meetingsDirectory.people.title")}>
      <h3>{t("meetingsDirectory.people.title")}</h3>
      <p className="settings-hint">{t("meetingsDirectory.people.help")}</p>
      <form
        className="settings-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) run(() => addMeetingPerson(name).then(() => setName("")));
        }}
      >
        <input
          className="settings-input"
          aria-label={t("meetingsDirectory.people.name")}
          placeholder={t("meetingsDirectory.people.name")}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className="settings-button" disabled={!name.trim()}>
          {t("meetingsDirectory.people.add")}
        </button>
      </form>
      {error && (
        <p role="alert" className="settings-error">
          {error}
        </p>
      )}
      {people.length === 0 && <p className="settings-hint">{t("meetingsDirectory.people.empty")}</p>}
      <ul className="directory-list">
        {people.map((person) => (
          <PersonRow
            key={person.id}
            person={person}
            others={people.filter((p) => p.id !== person.id)}
            run={run}
            reload={load}
          />
        ))}
      </ul>
    </section>
  );
}

function PersonRow({ person, others, run, reload }: { person: Person; others: Person[]; run: Run; reload: () => void }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"idle" | "rename" | "merge">("idle");
  const [name, setName] = useState(person.name);
  const [into, setInto] = useState("");
  const [labelling, setLabelling] = useState(false);
  // Its own labels, then the ones learned from the meetings it is named in, said as such (R3-11).
  const labels = [
    ...person.labels.map((path) => path.split("/").join(" › ")),
    ...person.learned.map((path) => `${path.split("/").join(" › ")} (${t("meetingsDirectory.people.fromMeetings")})`),
  ];

  return (
    <li className="directory-row">
      <div className="settings-row">
        <span>
          <strong>{person.name}</strong>
          {person.me && <span className="directory-badge">{t("meetingsDirectory.people.me")}</span>}
          <span className="settings-hint">
            {" · "}
            {[t("meetingsDirectory.meetings", { count: person.meetings }), ...labels].join(" · ")}
          </span>
        </span>
        <button type="button" className="row-button" onClick={() => setLabelling(true)}>
          {t("meetingsDirectory.people.editLabels")}
        </button>
        <button type="button" className="row-button" onClick={() => setMode(mode === "rename" ? "idle" : "rename")}>
          {t("meetingsDirectory.rename")}
        </button>
        {!person.me && (
          <button type="button" className="row-button" onClick={() => run(() => setMeetingMe(person.id))}>
            {t("meetingsDirectory.people.setMe")}
          </button>
        )}
        {others.length > 0 && (
          <button type="button" className="row-button" onClick={() => setMode(mode === "merge" ? "idle" : "merge")}>
            {t("meetingsDirectory.merge")}
          </button>
        )}
        {!person.me && (
          <Discard
            label={t("meetingsDirectory.delete")}
            ask={t("meetingsDirectory.people.deleteAsk", {
              name: person.name,
              meetings: t("meetingsDirectory.meetings", { count: person.meetings }),
            })}
            yes={t("meetingsDirectory.delete")}
            onYes={() => run(() => deleteMeetingPerson(person.id))}
          />
        )}
      </div>
      {labelling && (
        <LabelsDialog
          title={t("meetingsDirectory.people.labelsOf", { name: person.name })}
          chosen={person.labels}
          save={(labels) => setMeetingPersonLabels(person.id, labels)}
          onChanged={reload}
          onClose={() => setLabelling(false)}
        />
      )}
      {mode === "rename" && (
        <form
          className="settings-row"
          onSubmit={(event) => {
            event.preventDefault();
            run(() => renameMeetingPerson(person.id, name).then(() => setMode("idle")));
          }}
        >
          <input
            className="settings-input"
            autoFocus
            aria-label={t("meetingsDirectory.people.newName", { name: person.name })}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" className="settings-button" disabled={!name.trim()}>
            {t("meetingsDirectory.save")}
          </button>
        </form>
      )}
      {mode === "merge" && (
        <div className="settings-row">
          <select
            className="settings-input"
            aria-label={t("meetingsDirectory.people.mergeInto", { name: person.name })}
            value={into}
            onChange={(event) => setInto(event.target.value)}
          >
            <option value="">{t("meetingsDirectory.people.mergeInto", { name: person.name })}</option>
            {others.map((other) => (
              <option key={other.id} value={other.id}>
                {other.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="settings-button"
            disabled={!into}
            onClick={() => run(() => mergeMeetingPeople(person.id, into).then(() => setMode("idle")))}
          >
            {t("meetingsDirectory.merge")}
          </button>
          <span className="settings-hint">{t("meetingsDirectory.people.mergeHelp", { name: person.name })}</span>
        </div>
      )}
    </li>
  );
}
