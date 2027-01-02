import yearIcon from "@fluentui/svg-icons/icons/calendar_ltr_20_regular.svg?raw";
import openIcon from "@fluentui/svg-icons/icons/chevron_right_16_regular.svg?raw";
import cardsIcon from "@fluentui/svg-icons/icons/slide_multiple_20_regular.svg?raw";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Icon } from "../../common/Icon";
import { Skeleton } from "../../common/Skeleton";
import { Capybara } from "../capybara/Capybara";
import { useEarnedElsewhere } from "../capybara/useEarned";
import { useCardsDue } from "../cards/useCardsDue";
import { Asks } from "../common/Asks";
import { useCurriculum } from "../curriculum/useCurriculum";
import { useDesignerState } from "../curriculum/useDesignerState";
import { usePhone } from "../../common/usePhone";
import { useConnected } from "../data/connection";
import { underWay, useGeneration } from "../generation/useGeneration";
import { NewsPanel } from "../notifications/NewsPanel";
import { ProposalsPanel } from "../proposals/ProposalsPanel";
import { useYearOffered } from "../year/useYear";
import { Courses } from "./Courses";
import { ExerciseList } from "./ExerciseList";
import { GenerateControl } from "./GenerateControl";
import "../common/common.css";
import "./home.css";
import { StudyingNow } from "./StudyingNow";
import { Unsent } from "./Unsent";
import { useCapybara } from "./useCapybara";
import { useExercises } from "./useExercises";
import { UsageLimit } from "./UsageLimit";
import { Week } from "./Week";
import { LostWork } from "./LostWork";
import { Welcome } from "./Welcome";

/** The cards of today and the exercises on a line, and beside them the week, the courses and the news; for a new student, the
 * welcome. */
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
  const { dives, wears, oranges } = useCapybara();
  useEarnedElsewhere();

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
            {nothing && queue && underWay(queue).length === 0 && (
              <Asks>
                <GenerateControl onAsked={() => title.current?.focus()} />
              </Asks>
            )}
          </div>
          <CardsToday />
          <UsageLimit />
          <Unsent />
          <LostWork />
          <ProposalsPanel />
          <ExerciseList>{dives && <Capybara scene="dive" {...dives} />}</ExerciseList>
        </div>
        <div className="home-aside">
          <Week>{wears ? <Capybara scene="dressed" of={wears} fills="-270.5 130 1637.5 655" /> : oranges > 0 && <Capybara scene="week" of={{ n: oranges, met: true }} fills="-270.5 130 1637.5 655" />}</Week>
          <StudyingNow />
          <YearOffered />
          <Courses />
          <NewsPanel />
        </div>
      </div>
    </div>
  );
}

/** Today's cards: on a phone, which is where they are done most, the pile itself. */
function CardsToday() {
  const { t } = useTranslation("home");
  const phone = usePhone();
  const { data: cards } = useCardsDue();
  const connected = useConnected();
  if (!cards?.due) return null;
  if (phone)
    return (
      <section className="pile home-pile rise" aria-label={t("cards.title")}>
        <strong>{cards.due}</strong>
        <p>
          {t("cards.title")}
          <span>{t("cards.minutes", { minutes: cards.minutes })}</span>
        </p>
        {connected && (
          <Link to="/review" className="button button-go">
            {t("cards.start")}
          </Link>
        )}
      </section>
    );
  const line = (
    <>
      <Icon svg={cardsIcon} />
      {t("cards.title")} · {t("cards.count", { count: cards.due })} · {t("cards.minutes", { minutes: cards.minutes })}
    </>
  );
  if (!connected) return <p className="panel home-offer rise">{line}</p>;
  return (
    <Link to="/review" className="panel home-offer rise">
      {line}
      <Icon svg={openIcon} small />
    </Link>
  );
}

function YearOffered() {
  const { t } = useTranslation("translation");
  const year = useYearOffered();
  if (!year) return null;
  return (
    <Link to="/year" className="panel home-offer rise">
      <Icon svg={yearIcon} />
      {t("studyaid.view.year.title", { year })}
      <Icon svg={openIcon} small />
    </Link>
  );
}
