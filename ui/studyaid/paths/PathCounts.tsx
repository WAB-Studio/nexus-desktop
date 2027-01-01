import { useTranslation } from "react-i18next";
import type { PathCard } from "studyaid-client/community";

/** "5 courses · 26 topics"; without the topics while none of its courses is built. */
export function PathCounts({ path: { courses, topics } }: { path: Pick<PathCard, "courses" | "topics"> }) {
  const { t } = useTranslation(["paths", "settings"]);
  return [t("path.courses", { count: courses.length }), ...(topics ? [t("settings:proposal.topics", { count: topics })] : [])].join(" · ");
}
