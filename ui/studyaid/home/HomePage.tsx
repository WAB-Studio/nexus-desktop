import cardsIcon from "@fluentui/svg-icons/icons/slide_multiple_20_regular.svg?raw";
import yearIcon from "@fluentui/svg-icons/icons/calendar_ltr_20_regular.svg?raw";
import openIcon from "@fluentui/svg-icons/icons/chevron_right_16_regular.svg?raw";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Icon } from "../../common/Icon";
import { Skeleton } from "../../common/Skeleton";
import { Capybara } from "../capybara/Capybara";
import { useCurriculum } from "../curriculum/useCurriculum";
import { useDesignerState } from "../curriculum/useDesignerState";
import { api, keys } from "../data/client";
import { underWay, useGeneration } from "../generation/useGeneration";
import { NewsPanel } from "../notifications/NewsPanel";
import { ProposalsPanel } from "../proposals/ProposalsPanel";
import { useYearOffered } from "../year/useYear";
import { Courses } from "./Courses";
import { ExerciseList } from "./ExerciseList";
import { GenerateControl } from "./GenerateControl";
import "./home.css";
import { Unsent } from "./Unsent";
import { useCapybara } from "./useCapybara";
import { useExercises } from "./useExercises";
import { UsageLimit } from "./UsageLimit";
import { Usual } from "./Usual";
import { Week } from "./Week";
import { LostWork } from "./LostWork";
import { Welcome } from "./Welcome";
import { WhatsNew } from "./WhatsNew";

/** The exercises on a line, and beside them the week, the courses and the news; for a new student, the welcome. */
export default function HomePage() {
  const curriculum = useCurriculum();
  const { data: exercises } = useExercises();
  const designer = useDesignerState();

  // A new student's plan is being built until it has exercises: the designer proposes one course after another.
  const empty = exercises && exercises.open.length + exercises.closedTotal === 0;
  if (curriculum.isPending || (empty && designer.isPending))
    return (
      <div className="view">
        <Skeleton shape="cards" />
      </div>
    );
  const building = designer.busy || designer.data?.proposal || designer.data?.profileProposal;
  if (curriculum.data && (curriculum.data.tracks.length === 0 || (empty && building))) return <Welcome />;
  return <Home />;
}

function Home() {
  const { t } = useTranslation("home");
  const { data: exercises } = useExercises();
  const { data: queue } = useGeneration();
  const title = useRef<HTMLHeadingElement>(null);
  const { place, ending, onEnd, until, news, unsent, wears, units } = useCapybara();

  // They are written by themselves: asking is for when there is nothing to work on, nor on its way.
  const nothing = exercises && !exercises.open.some(({ onHold }) => !onHold);
  return (
    <div className="home">
      <div className="view home-columns">
        <div className="home-main">
          <div className="view-header">
            <h1 ref={title} tabIndex={-1}>
              {t("homePage.heading")}
            </h1>
            {nothing && queue && underWay(queue).length === 0 && <GenerateControl onAsked={() => title.current?.focus()} />}
          </div>
          <UsageLimit until={until}>{place === "sun" && <Capybara scene="sun" phase={ending ? undefined : "bask"} onEnd={onEnd} />}</UsageLimit>
          <WhatsNew lines={news.lines} brought={place === "box"} onClose={() => (news.close(), title.current?.focus())} />
          {unsent > 0 && <Unsent count={unsent} raft={place === "raft"} />}
          <LostWork />
          <ReviewsToday />
          <YearOffered />
          <ProposalsPanel />
          <ExerciseList>{place === "dive" && <Capybara scene="dive" phase={ending ? undefined : "under"} onEnd={onEnd} />}</ExerciseList>
        </div>
        <div className="home-aside">
          <Week>{(place === "week" || place === "leaves" || place === "dressed" || place === "headband") && <Usual place={place} wears={wears} />}</Week>
          <Courses>{place === "family" && <Capybara scene="family" count={units} />}</Courses>
          <NewsPanel />
        </div>
      </div>
    </div>
  );
}

/** Today's cards, apart from the exercises: they don't count for the week. */
function ReviewsToday() {
  const { t } = useTranslation("home");
  const { data } = useQuery({ queryKey: keys.cardsDue, queryFn: api.dueCards });
  if (!data?.due) return null;
  return (
    <Link to="/review" className="panel home-reviews rise">
      <Icon svg={cardsIcon} />
      {t("homePage.reviewsToday", { count: data.due, minutes: data.minutes })}
      <Icon svg={openIcon} small />
    </Link>
  );
}

function YearOffered() {
  const { t } = useTranslation("translation");
  const year = useYearOffered();
  if (!year) return null;
  return (
    <Link to="/year" className="panel home-reviews rise">
      <Icon svg={yearIcon} />
      {t("studyaid.view.year.title", { year })}
      <Icon svg={openIcon} small />
    </Link>
  );
}
