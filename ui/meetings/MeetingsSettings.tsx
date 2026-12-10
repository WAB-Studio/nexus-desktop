import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingsHistory, type PastMeeting } from "../api/meetings";
import { labelTree } from "./labels";
import "./MeetingsDialogs.css";
import { Corrections } from "./settings/Corrections";
import { Deepgram } from "./settings/Deepgram";
import { General } from "./settings/General";
import { Nodex } from "./settings/Nodex";
import "./settings/pages.css";
import { Storage } from "./settings/Storage";
import { Summaries } from "./settings/Summaries";

const PAGES = ["general", "deepgram", "summaries", "nodex", "storage", "corrections", "labels"] as const;
type Page = (typeof PAGES)[number];

/** Settings › Meetings, as Meeting Transcriber's settings: one page at a time. */
export function MeetingsSettings() {
  const { t } = useTranslation();
  const [past, setPast] = useState<PastMeeting[]>([]);
  const [page, setPage] = useState<Page>(PAGES[0]);
  useEffect(() => {
    meetingsHistory().then((list) => setPast(list ?? []), () => {});
  }, []);

  const body = () => {
    switch (page) {
      case "general":
        return <General />;
      case "deepgram":
        return <Deepgram />;
      case "summaries":
        return <Summaries />;
      case "nodex":
        return <Nodex />;
      case "storage":
        return <Storage />;
      case "corrections":
        return <Corrections past={past} />;
      case "labels":
        return <Labels past={past} />;
    }
  };

  return (
    <>
      <ul className="meetings-settings-tabs" role="tablist" aria-label={t("meetingsSettings.pagesLabel")}>
        {PAGES.map((id) => (
          <li key={id}>
            <button type="button" role="tab" aria-selected={id === page} onClick={() => setPage(id)}>
              {t(`meetingsSettings.pages.${id}`)}
            </button>
          </li>
        ))}
      </ul>
      {body()}
    </>
  );
}

/** The label tree with its counts. */
function Labels({ past }: { past: PastMeeting[] }) {
  const { t } = useTranslation();
  const tree = labelTree(past);
  return (
    <>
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
