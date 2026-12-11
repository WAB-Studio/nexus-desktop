import back from "@fluentui/svg-icons/icons/arrow_left_20_regular.svg?raw";
import generalIcon from "@fluentui/svg-icons/icons/edit_20_regular.svg?raw";
import transcriptionIcon from "@fluentui/svg-icons/icons/chat_20_regular.svg?raw";
import summariesIcon from "@fluentui/svg-icons/icons/note_20_regular.svg?raw";
import peopleIcon from "@fluentui/svg-icons/icons/people_20_regular.svg?raw";
import storageIcon from "@fluentui/svg-icons/icons/folder_20_regular.svg?raw";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingsHistory, type PastMeeting } from "../api/meetings";
import "../settings/settings.css";
import { moveFocus } from "../window/keys";
import { LabelsSettings } from "./LabelsSettings";
import "./MeetingsDialogs.css";
import { PeopleSettings } from "./PeopleSettings";
import { Corrections } from "./settings/Corrections";
import { General } from "./settings/General";
import "./settings/pages.css";
import { Storage } from "./settings/Storage";
import { Summaries } from "./settings/Summaries";
import { Transcription } from "./settings/Transcription";
import { Icon } from "../common/Icon";

// `deepgram` is the Transcription page: the Deepgram key's links (the core's notice too) open it by that id.
const PAGES = ["general", "deepgram", "summaries", "people", "storage"] as const;
export type Page = (typeof PAGES)[number];
/** Each page's icon in the rail, as Meeting Transcriber's settings have (R7-11). */
const ICONS: Record<Page, string> = {
  general: generalIcon,
  deepgram: transcriptionIcon,
  summaries: summariesIcon,
  people: peopleIcon,
  storage: storageIcon,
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
      case "deepgram":
        return (
          <>
            <Transcription />
            <Corrections past={past} />
          </>
        );
      case "summaries":
        return <Summaries />;
      case "people":
        return (
          <>
            <PeopleSettings />
            <LabelsSettings />
          </>
        );
      case "storage":
        return <Storage />;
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
          <Icon svg={back} />
        </button>
        <h1>{t("meetingsSettings.title")}</h1>
      </header>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t("meetingsSettings.pagesLabel")} onKeyDown={moveFocus}>
          <ul className="settings-nav-list">
            {PAGES.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  data-item
                  className="settings-nav-item meetings-settings-nav-item"
                  aria-current={id === page ? "page" : undefined}
                  onClick={() => onPage(id)}
                >
                  <span className="meetings-settings-nav-icon" aria-hidden dangerouslySetInnerHTML={{ __html: ICONS[id] }} />
                  <span className="meetings-settings-nav-label">{t(`meetingsSettings.pages.${id}`)}</span>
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
