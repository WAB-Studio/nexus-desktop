import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { fileMeetingTime, listMeetingTime, type MeetingTime as Waiting } from "../api/meetingTime";
import { logoFor } from "../window/icons";

// RF-44: a recorded meeting whose TimeLog project was a doubt waits here; the person picks it and it is sent.
export function MeetingTime() {
  const { t } = useTranslation();
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const reload = () => listMeetingTime().then(setWaiting, (e) => setError(errorCode(e)));
  useEffect(() => {
    reload();
  }, []);

  const file = async (entry: Waiting) => {
    setError(null);
    try {
      const id = chosen[entry.meeting] ?? entry.candidates[0]?.id;
      const project = entry.candidates.find((candidate) => candidate.id === id);
      if (project) await fileMeetingTime(entry.meeting, project);
    } catch (e) {
      setError(errorCode(e));
    }
    await reload();
  };

  if (waiting.length === 0 && !error) return null;
  return (
    <section className="panel meeting-time" aria-labelledby="meeting-time-title">
      <h2 id="meeting-time-title">{t("inbox.meetingTime.title")}</h2>
      {error && (
        <p className="inbox-notice" role="alert">
          {t(`inbox.meetingTime.errors.${error}`, { defaultValue: t("inbox.meetingTime.errors.failed") })}
        </p>
      )}
      <ul className="meeting-time-list">
        {waiting.map((entry) => (
          <li key={entry.meeting} className="inbox-row">
            <img className="logo inbox-row-logo" src={logoFor("timelog")} alt="" />
            <span className="item-text">
              <span className="item-title">{entry.title}</span>
              <span className="item-meta">
                {t("inbox.meetingTime.meta", {
                  date: new Date(entry.startedAtMs).toLocaleDateString(),
                  minutes: Math.ceil(entry.durationMs / 60000),
                })}
              </span>
            </span>
            <select
              className="inbox-field"
              aria-label={t("inbox.meetingTime.project")}
              value={chosen[entry.meeting] ?? entry.candidates[0]?.id ?? ""}
              onChange={(event) => setChosen({ ...chosen, [entry.meeting]: event.target.value })}
            >
              {entry.candidates.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="inbox-button"
              disabled={entry.candidates.length === 0}
              onClick={() => file(entry)}
            >
              {t("inbox.meetingTime.file")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
