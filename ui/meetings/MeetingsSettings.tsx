import back from "@fluentui/svg-icons/icons/arrow_left_20_regular.svg?raw";
import generalIcon from "@fluentui/svg-icons/icons/edit_20_regular.svg?raw";
import recordingIcon from "@fluentui/svg-icons/icons/mic_20_regular.svg?raw";
import deepgramIcon from "@fluentui/svg-icons/icons/chat_20_regular.svg?raw";
import summariesIcon from "@fluentui/svg-icons/icons/note_20_regular.svg?raw";
import nodexIcon from "@fluentui/svg-icons/icons/notebook_20_regular.svg?raw";
import storageIcon from "@fluentui/svg-icons/icons/folder_20_regular.svg?raw";
import correctionsIcon from "@fluentui/svg-icons/icons/text_proofing_tools_20_regular.svg?raw";
import peopleIcon from "@fluentui/svg-icons/icons/people_20_regular.svg?raw";
import labelsIcon from "@fluentui/svg-icons/icons/tag_20_regular.svg?raw";
import typesIcon from "@fluentui/svg-icons/icons/tag_multiple_20_regular.svg?raw";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingsHistory, type PastMeeting } from "../api/meetings";
import "../settings/settings.css";
import { moveFocus } from "../window/keys";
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
export type Page = (typeof PAGES)[number];
/** Each page's icon in the rail, as Meeting Transcriber's settings have (R7-11). */
const ICONS: Record<Page, string> = {
  general: generalIcon,
  recording: recordingIcon,
  deepgram: deepgramIcon,
  summaries: summariesIcon,
  nodex: nodexIcon,
  storage: storageIcon,
  corrections: correctionsIcon,
  people: peopleIcon,
  labels: labelsIcon,
  types: typesIcon,
};

/** A page id from a link, or the first page. */
export const pageOf = (asked: string | null | undefined): Page => PAGES.find((id) => id === asked) ?? PAGES[0];

interface Props {
  page: Page;
  onPage: (page: Page) => void;
  /** Back to the Meetings home. */
  onBack: () => void;
}

/** Meetings ⚙, as Meeting Transcriber's settings: Back, the pages in a rail on the left, one page at a time. */
export function MeetingsSettings({ page, onPage, onBack }: Props) {
  const { t } = useTranslation();
  const [past, setPast] = useState<PastMeeting[]>([]);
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
    <article
      className="meetings-settings"
      // RNF-16: Esc goes back to the Meetings home, unless a box or a dialog has it.
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        if ((event.target as HTMLElement).closest("input, textarea, select, dialog")) return;
        onBack();
      }}
    >
      <header className="meetings-detail-head">
        <button className="meetings-icon-button" aria-label={t("meetings.detail.back")} onClick={onBack}>
          <span aria-hidden dangerouslySetInnerHTML={{ __html: back }} />
        </button>
        <h1>{t("meetingsSettings.title")}</h1>
      </header>
      <div className="settings-layout">
        <nav aria-label={t("meetingsSettings.pagesLabel")} onKeyDown={moveFocus}>
          <ul className="sidebar-list">
            {PAGES.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  data-item
                  className="sidebar-item"
                  aria-current={id === page ? "page" : undefined}
                  onClick={() => onPage(id)}
                >
                  <span className="sidebar-icon" aria-hidden dangerouslySetInnerHTML={{ __html: ICONS[id] }} />
                  {t(`meetingsSettings.pages.${id}`)}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="settings-section">
          <h2 className="meetings-settings-title">{t(`meetingsSettings.pages.${page}`)}</h2>
          {body()}
        </div>
      </div>
    </article>
  );
}
