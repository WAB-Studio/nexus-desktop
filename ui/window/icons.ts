// Sidebar icons: Fluent UI System Icons (20 px, regular), by module or native view id.
import apps from "@fluentui/svg-icons/icons/apps_20_regular.svg?raw";
import queue from "@fluentui/svg-icons/icons/arrow_clockwise_dashes_20_regular.svg?raw";
import wordbook from "@fluentui/svg-icons/icons/book_letter_20_regular.svg?raw";
import history from "@fluentui/svg-icons/icons/history_20_regular.svg?raw";
import inbox from "@fluentui/svg-icons/icons/mail_inbox_20_regular.svg?raw";
import nodex from "@fluentui/svg-icons/icons/notebook_20_regular.svg?raw";
import settings from "@fluentui/svg-icons/icons/settings_20_regular.svg?raw";
import timelog from "@fluentui/svg-icons/icons/timer_20_regular.svg?raw";
import meetings from "@fluentui/svg-icons/icons/video_20_regular.svg?raw";
import homefund from "@fluentui/svg-icons/icons/wallet_20_regular.svg?raw";
import panel from "@fluentui/svg-icons/icons/panel_left_20_regular.svg?raw";

const icons: Record<string, string> = { homefund, nodex, timelog, wordbook, meetings, inbox, history, queue, settings };

/** The sidebar's own collapse button. */
export const toggleIcon = panel;

/** The icon's SVG markup; a module without its own gets a generic one. */
export const iconFor = (id: string) => icons[id] ?? apps;
