import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TrackMastery } from "studyaid-client/community";
import { useMedia } from "../../common/useMedia";
import { Capybara } from "../capybara/Capybara";
import type { Of } from "../capybara/scenes";
import { useAllEarned, useEarned } from "../capybara/useEarned";
import { useCurriculum, useCurriculumProgress } from "../curriculum/useCurriculum";
import { COLORS, trackColor } from "../lib/trackColor";
import "./water.css";

interface Track {
  name: string;
  color: string;
  topics: { id: string; name: string }[];
}

/** The student's own pond: a lily pad for each topic mastered, and the capybara, which grows with the courses finished; and
 * which of those topics are due for a review. */
export function Pond() {
  const { t, i18n } = useTranslation();
  const { data: curriculum } = useCurriculum();
  const { data: progress } = useCurriculumProgress();
  const { topics, grown: courses } = useAllEarned() ?? {};
  const review = topics?.filter(({ id }) => progress?.topics[id]?.phase === "review").map(({ name }) => name);
  const fresh = useEarned("topics", topics);
  const grew = useEarned("grown", courses).length > 0;
  const tracks = curriculum?.tracks.map(({ id, name }) => ({
    name,
    color: trackColor(curriculum, id),
    topics: (topics ?? []).filter(({ track }) => track === id).map(({ id, name }) => ({ id, name })),
  }));
  return (
    <Mastered tracks={topics && tracks} fresh={fresh} courses={courses?.length} grew={grew}>
      {!!review?.length && <p>{t("studyaid.view.pondReview", { names: new Intl.ListFormat(i18n.language).format(review) })}</p>}
    </Mastered>
  );
}

/** Another student's: only how many topics of each track, so its capybara is the grown one. */
export const TheirPond = ({ mastery }: { mastery: TrackMastery[] }) => (
  <Mastered
    tracks={mastery.map(({ name, topics }, i) => ({
      name,
      color: COLORS[i % COLORS.length],
      topics: Array.from({ length: topics }, (_, n) => ({ id: `${name} ${n}`, name })),
    }))}
  />
);

/** How many topics, the pond with them and which tracks they are of, over `children`. Without `tracks` yet, its room. */
function Mastered({ tracks, children, ...of }: Omit<Of<"pond">, "tracks" | "narrow"> & { tracks: Track[] | undefined; children?: ReactNode }) {
  const { t } = useTranslation();
  const narrow = useMedia("(max-width: 44em)");
  const count = tracks?.reduce((sum, { topics }) => sum + topics.length, 0);
  return (
    <section className="profile-section">
      <h2>{count ? t("studyaid.view.year.topics", { count }) : t("studyaid.view.masters")}</h2>
      <div className="pond">
        {tracks && (
          <Capybara
            scene="pond"
            of={{ ...of, narrow, tracks: tracks.map(({ color, topics }) => ({ color, topics })) }}
            phase="live"
            from={of.fresh?.length || of.grew ? "news" : "live"}
            daylight
            // What is being drawn moves first.
            priority={-1}
            label={t("studyaid.view.pond", { count })}
          />
        )}
      </div>
      <MasteryList mastery={(tracks ?? []).filter(({ topics }) => topics.length).map(({ topics, ...track }) => ({ ...track, topics: topics.length }))} />
      {children}
    </section>
  );
}

/** How many topics of each track; `color`, its lily pads'. */
export function MasteryList({ mastery }: { mastery: (TrackMastery & { color?: string })[] }) {
  const { t } = useTranslation();
  return (
    <ul className="mastery">
      {mastery.map(({ name, topics, color }) => (
        <li key={name} className="chip chip-neutral">
          {color && <span className="mastery-color" style={{ background: color }} />}
          {name} · {t("studyaid.view.topics", { count: topics })}
        </li>
      ))}
    </ul>
  );
}
