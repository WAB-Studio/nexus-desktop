// Settings' tabs, and opening one from any other view.
import { navigate } from "../window/navigate";

export const SECTIONS = ["general", "account", "apps", "claude", "voice", "focus", "system"] as const;
export type Section = (typeof SECTIONS)[number];

// The last section chosen opens again next time; one that no longer exists opens the first.
const STORAGE_KEY = "settings.section";
export const lastSection = (): Section => {
  const stored = localStorage.getItem(STORAGE_KEY);
  return SECTIONS.find((section) => section === stored) ?? SECTIONS[0];
};
export const keepSection = (section: Section) => localStorage.setItem(STORAGE_KEY, section);

export function openSettings(section: Section) {
  keepSection(section);
  navigate("settings");
}
