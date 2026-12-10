import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingsHistory, type PastMeeting } from "../api/meetings";
import { LabelsSettings } from "./LabelsSettings";
import "./MeetingsDialogs.css";
import { PeopleSettings } from "./PeopleSettings";
import { RecordingSettings } from "./RecordingSettings";
import { Corrections } from "./settings/Corrections";
import { Deepgram } from "./settings/Deepgram";
import { General } from "./settings/General";
import { Nodex } from "./settings/Nodex";
import "./settings/pages.css";
import { Storage } from "./settings/Storage";
import { Summaries } from "./settings/Summaries";
import { TypesSettings } from "./TypesSettings";

const PAGES = ["general", "recording", "deepgram", "summaries", "nodex", "storage", "corrections", "people", "labels", "types"] as const;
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
      case "recording":
        return <RecordingSettings />;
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
      case "people":
        return <PeopleSettings />;
      case "labels":
        return <LabelsSettings />;
      case "types":
        return <TypesSettings />;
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

