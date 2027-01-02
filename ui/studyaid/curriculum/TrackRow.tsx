import swapIcon from "@fluentui/svg-icons/icons/arrow_swap_20_regular.svg?raw";
import versionsIcon from "@fluentui/svg-icons/icons/history_20_regular.svg?raw";
import pinnedIcon from "@fluentui/svg-icons/icons/pin_16_regular.svg?raw";
import pinIcon from "@fluentui/svg-icons/icons/pin_20_regular.svg?raw";
import unpinIcon from "@fluentui/svg-icons/icons/pin_off_20_regular.svg?raw";
import buildIcon from "@fluentui/svg-icons/icons/wrench_20_regular.svg?raw";
import { useTranslation } from "react-i18next";
import type { CurriculumProgress } from "studyaid-client/api";
import { Icon } from "../../common/Icon";
import { Menu, type MenuItem } from "../../common/Menu";
import { useConnected } from "../data/connection";
import { courseShare, isSketch, topicCounts } from "../lib/roadmap";
import { liveTopics, percent, type TrackInfo } from "../lib/syllabus";
import { CourseLogo } from "./CourseLogo";
import { Bar, PlacedCount } from "./Progress";

interface TrackRowProps {
  info: TrackInfo;
  progress: CurriculumProgress | undefined;
  selected: boolean;
  onSelect: () => void;
  onBuild: () => void;
  onRebuild: () => void;
  /** Only for a track that has a course and is not in course. */
  onPutInCourse?: () => void;
  onTogglePin: () => void;
  onVersions: () => void;
}

export const trackRowId = (track: string) => `syllabus-track-${track}`;

/** A track: its state, its course with how much is mastered (and apart, what is in practice or placed) and its actions. */
export function TrackRow({ info, progress, selected, onSelect, ...actions }: TrackRowProps) {
  const { t } = useTranslation("settings");
  const { track, view, shown, current, next } = info;
  const built = shown && !isSketch(shown) ? shown : undefined;
  const disabled = !useConnected();
  const items: (MenuItem | false | undefined)[] = [
    next !== null && { label: t("curriculum.build", { level: next }), icon: buildIcon, disabled, onSelect: actions.onBuild },
    current !== null && { label: t("curriculum.rebuild", { level: current }), icon: buildIcon, disabled, onSelect: actions.onRebuild },
    actions.onPutInCourse && { label: t("curriculum.putInCourse"), icon: swapIcon, disabled, onSelect: actions.onPutInCourse },
    view?.inFocus && {
      label: t(view.pinned ? "curriculum.unpin" : "curriculum.pin"),
      icon: view.pinned ? unpinIcon : pinIcon,
      disabled,
      onSelect: actions.onTogglePin,
    },
    { label: t("curriculum.versions"), icon: versionsIcon, onSelect: actions.onVersions },
  ];
  return (
    <li className="track-row" data-selected={selected || undefined}>
      <button type="button" id={trackRowId(track.id)} className="track-row-choose" aria-current={selected || undefined} onClick={onSelect}>
        <CourseLogo track={track.id} level={shown?.level} size="md" />
        <span className="track-row-text">
          <span className="track-row-name">
            <span data-paused={!track.active || undefined}>{track.name}</span>
            {view?.inFocus && <span className="chip chip-accent">{t("curriculum.inCourse")}</span>}
            {view?.pinned && (
              <span role="img" aria-label={t("curriculum.pinned")} title={t("curriculum.pinned")}>
                <Icon svg={pinnedIcon} small />
              </span>
            )}
            {!track.active && <span className="chip chip-wait">{t("curriculum.paused")}</span>}
            {view?.completed && <span className="chip chip-ok">{t("curriculum.completed")}</span>}
          </span>
          <span className="track-row-course">
            {built ? (
              <CourseTopics level={built.level} counts={topicCounts(liveTopics(built), progress?.topics)} />
            ) : shown ? (
              t("curriculum.courseSketch", { level: shown.level })
            ) : (
              t("curriculum.noCourse")
            )}
          </span>
        </span>
        {built && <Mastered name={track.name} level={built.level} share={courseShare(built, progress)} />}
      </button>
      <Menu label={t("curriculum.trackActions", { name: track.name })} items={items.filter((item) => !!item)} />
    </li>
  );
}

function CourseTopics({ level, counts }: { level: number; counts: ReturnType<typeof topicCounts> }) {
  const { t } = useTranslation("settings");
  return (
    <>
      <span>
        {t("curriculum.courseTopics", { level, done: counts.practiced, count: counts.total })}
        {counts.inPractice > 0 && ` · ${t("curriculum.inPractice", { count: counts.inPractice })}`}
      </span>
      <PlacedCount count={counts.placed} />
    </>
  );
}

function Mastered({ name, level, share }: { name: string; level: number; share: number }) {
  const { t } = useTranslation("settings");
  return (
    <span className="track-row-mastered">
      {t("curriculum.mastered", { percent: percent(share) })}
      <Bar value={share} label={t("curriculum.barLabel", { name, level, percent: percent(share) })} />
    </span>
  );
}
