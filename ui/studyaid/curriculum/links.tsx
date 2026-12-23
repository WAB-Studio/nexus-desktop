// The ways from a course or a track to what is read in it.
import bookIcon from "@fluentui/svg-icons/icons/book_open_20_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Course, CurriculumProgress } from "studyaid-client/api";
import { courseKey } from "studyaid-client/programs";
import { Icon } from "../../common/Icon";
import { useCurriculum } from "./useCurriculum";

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

/** Into reading from a track or a habit linked to one; nothing for a track that teaches no language. */
export function ReadLink({ track, habit }: { track?: string; habit?: string }) {
  const { t } = useTranslation("home");
  const { data } = useCurriculum();
  if (!track || !data?.tracks.find(({ id }) => id === track)?.targetLanguage) return null;
  return (
    <Link className="button button-small button-ghost" to={`/reading?${new URLSearchParams({ track, ...(habit && { habit }) })}`}>
      <Icon svg={bookIcon} />
      {t("reading.open")}
    </Link>
  );
}
