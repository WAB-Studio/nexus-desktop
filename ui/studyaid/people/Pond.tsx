import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TrackMastery } from "studyaid-client/community";
import { useMedia } from "../../common/useMedia";
import { Capybara } from "../capybara/Capybara";
import { useEarned } from "../capybara/useEarned";
import { useCurriculum, useCurriculumProgress } from "../curriculum/useCurriculum";
import { coursesDone, topicsMastered } from "../lib/earned";
import { COLORS, trackColor } from "../lib/trackColor";
import "./water.css";

const PHONE = "(max-width: 44em)";

/** The student's own pond: a lily pad for each topic mastered, and the capybara, which grows with the courses finished. */
export function Pond() {
  const { t } = useTranslation();
  const { data: curriculum } = useCurriculum();
  const { data: progress } = useCurriculumProgress();
  const narrow = useMedia(PHONE);
  const topics = useMemo(() => curriculum && progress && topicsMastered(curriculum, progress), [curriculum, progress]);
  const courses = useMemo(() => curriculum && progress && coursesDone(curriculum, progress), [curriculum, progress]);
  const fresh = useEarned("topics", topics);
  const grew = useEarned("grown", courses).length > 0;
  const [told, setTold] = useState(false);
  if (!curriculum || !topics || !courses) return <div className="pond" />;
  const tracks = curriculum.tracks.map(({ id }) => ({
    color: trackColor(curriculum, id),
    topics: topics.filter(({ track }) => track === id).map(({ id }) => id),
  }));
  return (
    <div className="pond">
      <Capybara
        scene="pond"
        of={{ tracks, fresh, courses: courses.length, grew, narrow }}
        // Made again for another width, it has told it already.
        seen={told || (!fresh.length && !grew)}
        onEnd={() => (fresh.length > 0 || grew) && setTold(true)}
        daylight
        label={t("studyaid.view.pond", { count: topics.length })}
      />
    </div>
  );
}

/** Another student's, if they show it: only how many topics of each track, so its capybara is the grown one. */
export function TheirPond({ mastery }: { mastery: TrackMastery[] }) {
  const { t } = useTranslation();
  const narrow = useMedia(PHONE);
  const tracks = mastery.map(({ name, topics }, i) => ({ color: COLORS[i % COLORS.length], topics: Array.from({ length: topics }, (_, n) => `${name} ${n}`) }));
  return (
    <div className="pond">
      <Capybara scene="pond" of={{ tracks, narrow }} seen daylight label={t("studyaid.view.pond", { count: mastery.reduce((sum, { topics }) => sum + topics, 0) })} />
    </div>
  );
}

/** How many topics of each track. */
export function MasteryList({ mastery }: { mastery: TrackMastery[] }) {
  const { t } = useTranslation();
  return (
    <ul className="mastery">
      {mastery.map(({ name, topics }) => (
        <li key={name} className="chip chip-neutral">
          {name} · {t("studyaid.view.topics", { count: topics })}
        </li>
      ))}
    </ul>
  );
}
