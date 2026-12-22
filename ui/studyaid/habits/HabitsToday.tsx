import checkIcon from "@fluentui/svg-icons/icons/checkmark_16_regular.svg?raw";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { MAX_HABIT_MINUTES, type HabitView } from "studyaid-client/habits";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { NumberField } from "../../common/NumberField";
import { ReadLink } from "../curriculum/links";
import { api } from "../data/client";
import "./habits.css";
import { useHabits, useHabitWrite } from "./useHabits";

/** For the home: the habits today asks for, or already checked today; nothing when there is none. */
export function HabitsToday() {
  const { t } = useTranslation("home");
  const id = useId();
  const habits = useHabits().data?.habits.filter(({ today }) => today) ?? [];
  if (habits.length === 0) return null;
  return (
    <section className="panel" aria-labelledby={id}>
      <div className="panel-header">
        <h2 id={id}>{t("habits.todayHeading")}</h2>
        <Link to="/habits">{t("habits.all")}</Link>
      </div>
      <ul className="habit-list rise-list">
        {habits.map((habit) => (
          <HabitToday key={habit.id} habit={habit} />
        ))}
      </ul>
    </section>
  );
}

/** One press checks today with the planned minutes, another takes it back; or with other minutes. */
function HabitToday({ habit }: { habit: HabitView }) {
  const { t } = useTranslation("home");
  const { id, definition, checkedToday, minutesToday } = habit;
  const write = useHabitWrite();
  const [writing, setWriting] = useState(false);
  const [minutes, setMinutes] = useState<number | null>(null);
  // Closed from here, the number gives the focus back to the button that opened it.
  const closed = useRef(false);
  const close = () => {
    closed.current = true;
    setWriting(false);
  };
  return (
    <li className="item habit-today">
      <div className="item-text">
        <div className="habit-name">{definition.name}</div>
        {definition.cue && <div className="item-meta">{definition.cue}</div>}
      </div>
      <ReadLink track={definition.track} habit={id} />
      {writing ? (
        <form
          className="row-actions rise"
          onSubmit={(event) => {
            event.preventDefault();
            if (minutes && !write.isPending) write.mutateAsync(() => api.checkHabit(id, undefined, minutes)).then(close, () => {});
          }}
        >
          <NumberField autoFocus label={t("habits.minutesLabel")} min={1} max={MAX_HABIT_MINUTES} value={minutes} onChange={setMinutes} />
          <Button type="submit" className="button button-small" disabled={!minutes} pending={write.isPending}>
            {t("habits.saveMinutes")}
          </Button>
          <Button className="button button-small button-ghost" onClick={close}>
            {t("habits.cancel")}
          </Button>
        </form>
      ) : (
        <Button
          className="link"
          autoFocus={closed.current}
          onClick={() => {
            setMinutes(minutesToday ?? definition.minutes ?? null);
            setWriting(true);
          }}
        >
          {checkedToday && minutesToday !== undefined ? t("habits.minutesDone", { minutes: minutesToday }) : t("habits.otherMinutes")}
        </Button>
      )}
      <Button
        className="button button-small"
        aria-pressed={checkedToday}
        onClick={() => write.isPending || write.mutate(() => (checkedToday ? api.uncheckHabit(id) : api.checkHabit(id)))}
      >
        {checkedToday && <Icon svg={checkIcon} small />}
        {t("habits.done")}
      </Button>
    </li>
  );
}
