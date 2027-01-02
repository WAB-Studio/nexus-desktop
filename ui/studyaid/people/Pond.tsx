import { useTranslation } from "react-i18next";
import { useMedia } from "../../common/useMedia";
import { Capybara } from "../capybara/Capybara";
import { useAllEarned, useEarned } from "../capybara/useEarned";
import { useCurriculum, useCurriculumProgress, useFocus, useTrackColors } from "../curriculum/useCurriculum";
import "./water.css";

/** The student's own pond: a lily pad for each topic mastered, and the capybara, which grows with the courses finished; and
 * which of those topics are due for a review. */
export function Pond() {
  const { t, i18n } = useTranslation();
  const narrow = useMedia("(max-width: 44em)");
  const { data: curriculum } = useCurriculum();
  const { data: progress } = useCurriculumProgress();
  const colored = !useFocus().isPending;
  const color = useTrackColors();
  const { topics, grown: courses } = useAllEarned() ?? {};
  const review = topics?.filter(({ id }) => progress?.topics[id]?.phase === "review").map(({ name }) => name);
  const fresh = useEarned("topics", topics);
  const grew = useEarned("grown", courses).length > 0;
  const tracks = topics && colored && curriculum?.tracks.map(({ id }) => ({
    color: color(id),
    topics: topics.filter(({ track }) => track === id).map(({ id, name }) => ({ id, name })),
  }));
  const count = tracks && tracks.reduce((sum, { topics }) => sum + topics.length, 0);
  return (
    <section className="profile-section">
      <div className="pond">
        {tracks && (
          <Capybara
            scene="pond"
            of={{ narrow, tracks, fresh, courses: courses?.length, grew }}
            phase="live"
            from={fresh.length || grew ? "news" : "live"}
            daylight
            // What is being drawn moves first.
            priority={-1}
            label={t("studyaid.view.pond", { count })}
          />
        )}
      </div>
      {!!review?.length && <p>{t("studyaid.view.pondReview", { names: new Intl.ListFormat(i18n.language).format(review) })}</p>}
    </section>
  );
}
