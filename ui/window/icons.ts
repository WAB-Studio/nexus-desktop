// Sidebar icons: Fluent UI System Icons (20 px, regular), by module or native view id.
import apps from "@fluentui/svg-icons/icons/apps_20_regular.svg?raw";
import sync from "@fluentui/svg-icons/icons/arrow_clockwise_dashes_20_regular.svg?raw";
import wordbook from "@fluentui/svg-icons/icons/book_letter_20_regular.svg?raw";
import home from "@fluentui/svg-icons/icons/home_20_regular.svg?raw";
import history from "@fluentui/svg-icons/icons/history_20_regular.svg?raw";
import inbox from "@fluentui/svg-icons/icons/mail_inbox_20_regular.svg?raw";
import nodex from "@fluentui/svg-icons/icons/notebook_20_regular.svg?raw";
import settings from "@fluentui/svg-icons/icons/settings_20_regular.svg?raw";
import timelog from "@fluentui/svg-icons/icons/timer_20_regular.svg?raw";
import meetings from "@fluentui/svg-icons/icons/video_20_regular.svg?raw";
import homefund from "@fluentui/svg-icons/icons/wallet_20_regular.svg?raw";
import panel from "@fluentui/svg-icons/icons/panel_left_20_regular.svg?raw";
import panelExpand from "@fluentui/svg-icons/icons/panel_left_expand_20_regular.svg?raw";
import eyeOff from "@fluentui/svg-icons/icons/eye_off_20_regular.svg?raw";
import homefundLogo from "../assets/logos/homefund.svg";
import nexusLogo from "../assets/logos/nexus.svg";
import meetingsLogo from "../assets/logos/meetings.svg";
import nodexLogo from "../assets/logos/nodex.svg";
import studyaidLogo from "../assets/logos/studyaid.svg";
import timelogLogo from "../assets/logos/timelog.svg";
import wordbookLogo from "../assets/logos/wordbook.svg";

const icons: Record<string, string> = { home, homefund, nodex, timelog, wordbook, meetings, inbox, history, sync, settings };

// An app's own logo, by module id: it replaces the icon. A module missing here keeps its icon.
const logos: Record<string, string> = {
  homefund: homefundLogo,
  nodex: nodexLogo,
  timelog: timelogLogo,
  studyaid: studyaidLogo,
  wordbook: wordbookLogo,
  meetings: meetingsLogo,
};

/** The URL of the app's logo, if it has one. */
export const logoFor = (id: string): string | undefined => logos[id];

/** Nexus's own logo, beside its name in the sidebar and at the start of the bar. */
export const brandLogo = nexusLogo;

/** The sidebar's own collapse button, and the rail's arrow that opens it again. */
export const toggleIcon = panel;
export const expandIcon = panelExpand;

/** The icon's SVG markup; a module without its own gets a generic one. */
export const iconFor = (id: string) => icons[id] ?? apps;

/** RF-44: private mode's switch. */
export const privateIcon = eyeOff;
