import cardsIcon from "@fluentui/svg-icons/icons/slide_multiple_20_regular.svg?raw";
import openIcon from "@fluentui/svg-icons/icons/chevron_right_16_regular.svg?raw";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Icon } from "../../common/Icon";
import { Skeleton } from "../../common/Skeleton";
import { useCurriculum } from "../curriculum/useCurriculum";
import { useDesignerState } from "../curriculum/useDesignerState";
import { api, keys } from "../data/client";
import { underWay, useGeneration } from "../generation/useGeneration";
import { NewsPanel } from "../notifications/NewsPanel";
import { ProposalsPanel } from "../proposals/ProposalsPanel";
import { Courses } from "./Courses";
import { ExerciseList } from "./ExerciseList";
import { GenerateControl } from "./GenerateControl";
import "./home.css";
import { useExercises } from "./useExercises";
import { UsageLimit } from "./UsageLimit";
import { Week } from "./Week";
import { LostWork } from "./LostWork";
import { Welcome } from "./Welcome";
import { WhatsNew } from "./WhatsNew";

/** The exercises on a line, and beside them the week, the courses and the news; for a new student, the welcome. */
export default function HomePage() {
  const { t } = useTranslation("home");
  const curriculum = useCurriculum();
  const { data: exercises } = useExercises();
  const designer = useDesignerState();
  const { data: queue } = useGeneration();
  const title = useRef<HTMLHeadingElement>(null);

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
          <UsageLimit />
          <WhatsNew onClosed={() => title.current?.focus()} />
          <LostWork />
          <ReviewsToday />
          <ProposalsPanel />
          <ExerciseList />
        </div>
        <div className="home-aside">
          <Week />
          <Courses />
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
