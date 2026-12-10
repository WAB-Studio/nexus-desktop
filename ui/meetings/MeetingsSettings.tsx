import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingsHistory, type PastMeeting } from "../api/meetings";
import { DeepgramKey } from "../settings/DeepgramKey";
import { labelTree } from "./labels";
import "./MeetingsDialogs.css";
import { RecordingSettings } from "./RecordingSettings";

/** Settings › Meetings, as Meeting Transcriber's settings: the Deepgram key and the label tree with its counts. */
export function MeetingsSettings() {
  const { t } = useTranslation();
  const [past, setPast] = useState<PastMeeting[]>([]);
  useEffect(() => {
    meetingsHistory().then((list) => setPast(list ?? []), () => {});
  }, []);
  const tree = labelTree(past);

  return (
    <>
      <DeepgramKey />
      <RecordingSettings />
      <section className="settings-group" aria-label={t("meetings.labels.title")}>
        <h3>{t("meetings.labels.projects")}</h3>
        <p className="settings-hint">{t("meetings.settings.labelsHelp")}</p>
        {/* TODO: adding, renaming and deleting a label across meetings, and Meeting Transcriber's "Types". */}
        {tree.length === 0 && <p className="settings-hint">{t("meetings.labels.empty")}</p>}
        <ul className="meetings-tree">
          {tree.map((label) => (
            <li key={label.path} className="meetings-tree-row" data-depth={Math.min(label.depth, 2)}>
              <span>{label.name}</span>
              <span className="meetings-data">{t("meetings.labels.count", { count: label.count })}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
