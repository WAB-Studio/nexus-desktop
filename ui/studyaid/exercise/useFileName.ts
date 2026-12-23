import { useTranslation } from "react-i18next";
import { STATEMENT_TABLES_FILE, TABS, tabLabelKey, type Tab } from "studyaid-client/views";

/** The student's name for a file of the exercise: the tab it is, when it is one. */
export function useFileName() {
  const { t } = useTranslation("catalog");
  return (path: string) => {
    if (path === STATEMENT_TABLES_FILE) return t("uiLabels.startHere");
    const tab = (Object.keys(TABS) as Tab[]).find((tab) => TABS[tab].file === path) as Exclude<Tab, "editor"> | undefined;
    return tab ? t(`uiLabels.${tabLabelKey(tab)}`) : path;
  };
}
