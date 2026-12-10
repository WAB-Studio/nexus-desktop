import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { addMeetingPerson, meetingPeople, renameMeetingPerson, setMeetingMe, type Person } from "../../api/meetingDirectory";
import { useRefusal } from "../refusal";

/** Meeting Transcriber's "You › Your name" (R7-11): the name the microphone's voice takes in every transcript. */
export function YourName() {
  const { t } = useTranslation();
  const refusal = useRefusal();
  const [me, setMe] = useState<Person | null>(null);
  const [name, setName] = useState("");
  const [said, setSaid] = useState<{ error: string | null; saved: boolean }>({ error: null, saved: false });
  const load = () =>
    meetingPeople().then((people) => {
      const found = people.find((person) => person.me) ?? null;
      setMe(found);
      setName(found?.name ?? "");
    }, () => {});
  useEffect(() => {
    load();
  }, []);

  const typed = name.trim();
  const save = () => {
    if (!typed || typed === me?.name) return;
    // With nobody as me yet, the name becomes a person who is.
    const call = me ? renameMeetingPerson(me.id, typed) : addMeetingPerson(typed).then(setMeetingMe);
    call.then(
      () => {
        setSaid({ error: null, saved: true });
        load();
      },
      (e) => setSaid({ error: refusal(e), saved: false }),
    );
  };

  return (
    <section className="settings-group" aria-label={t("meetingsSettings.general.you")}>
      <h2>{t("meetingsSettings.general.you")}</h2>
      <form
        className="settings-field"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <label htmlFor="meetings-your-name">{t("meetingsSettings.general.yourName")}</label>
        <div className="settings-row">
          <input
            id="meetings-your-name"
            className="settings-input"
            aria-describedby="meetings-your-name-help"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setSaid({ error: null, saved: false });
            }}
          />
          <button className="settings-button" disabled={!typed || typed === me?.name}>
            {t("meetingsSettings.save")}
          </button>
        </div>
        <p id="meetings-your-name-help" className="settings-hint">
          {t("meetingsSettings.general.yourNameHelp")}
        </p>
      </form>
      {said.error && (
        <p role="alert" className="settings-error">
          {said.error}
        </p>
      )}
      {said.saved && (
        <p role="status" className="settings-hint">
          {t("settings.saved")}
        </p>
      )}
    </section>
  );
}
