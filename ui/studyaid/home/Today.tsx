import arrowIcon from "@fluentui/svg-icons/icons/arrow_right_16_regular.svg?raw";
import cardsIcon from "@fluentui/svg-icons/icons/slide_multiple_20_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { CardsDue } from "studyaid-client/api";
import { Icon } from "../../common/Icon";
import { useCardsDue } from "../cards/useCardsDue";
import { ExerciseBubble } from "./ExerciseBubble";
import { exerciseNow } from "./ExerciseList";
import { useExercises } from "./useExercises";

/** Today's two things side by side, each with its own way in: the cards, to remember, and the exercise to work on now, to
 * think through. With only one of them, it has the row. */
export function Today() {
  const { data: exercises } = useExercises();
  const { data: cards, isPending } = useCardsDue();
  const now = exercises && exerciseNow(exercises);
  // Together, so that neither makes room for the other after it showed.
  if (!exercises || isPending || (!now && !cards?.due)) return null;
  return (
    <div className="home-today rise-list">
      {!!cards?.due && <CardsToday cards={cards} />}
      {now && <ExerciseBubble exercise={now} current={now.status === "in_progress"} logo />}
    </div>
  );
}

function CardsToday({ cards: { due, minutes } }: { cards: CardsDue }) {
  const { t } = useTranslation("home");
  return (
    <Link to="/review" className="exercise-bubble home-cards">
      <span className="exercise-track">
        <Icon svg={cardsIcon} />
        {t("cards.title")}
      </span>
      <span className="exercise-title">{t("cards.count", { count: due })}</span>
      <span className="exercise-foot">
        {t("cards.minutes", { minutes })}
        <span className="button button-small exercise-go">
          {t("cards.start")}
          <Icon svg={arrowIcon} small />
        </span>
      </span>
    </Link>
  );
}
