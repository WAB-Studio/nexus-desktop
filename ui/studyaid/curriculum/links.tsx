import bookIcon from "@fluentui/svg-icons/icons/book_open_20_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Course, CurriculumProgress } from "studyaid-client/api";
import { courseKey } from "studyaid-client/programs";
import { Icon } from "../../common/Icon";

/** Opens the course's manual; nothing until it has one. `iconOnly` where there is no room for its name. */
export function ManualLink(props: { course: Course; progress: CurriculumProgress | undefined; iconOnly?: boolean }) {
  const { course, progress, iconOnly } = props;
  const { t } = useTranslation("home");
  if (!progress?.courses[courseKey(course)]?.manual) return null;
  const name = t("manual.open");
  return (
    <Link
      className={iconOnly ? "button button-small button-icon" : "button button-small"}
      to={`/manual/${encodeURIComponent(course.track)}/${course.level}`}
      aria-label={iconOnly ? name : undefined}
      title={iconOnly ? name : undefined}
    >
      <Icon svg={bookIcon} />
      {!iconOnly && name}
    </Link>
  );
}
