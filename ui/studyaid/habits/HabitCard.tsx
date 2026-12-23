import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { DayMark, HabitView } from "studyaid-client/habits";
import { Button } from "../../common/Button";
import { useKept } from "../../common/kept";
import { useConfirm } from "../../common/useConfirm";
import { ReadLink } from "../curriculum/links";
import { useCurriculum } from "../curriculum/useCurriculum";
import { api } from "../data/client";
import { cadenceText } from "../lib/habits";
import { dayName, shortDate } from "../lib/time";
import { draftOf, type HabitDraft } from "./habitDraft";
import { HabitForm } from "./HabitForm";
import { useHabitWrite } from "./useHabits";

/** A habit with its week, its last days and the weeks before; its form in its place while it is changed. */
export function HabitCard({ habit, earliest, onRetired }: { habit: HabitView; earliest: string; onRetired: () => void }) {
  const { t } = useTranslation(["home", "catalog"]);
  const { id, definition, week, weeks } = habit;
  const { name, cue, minutes, track } = definition;
  const write = useHabitWrite();
  const { ask, dialog } = useConfirm();
  const [draft, setDraft] = useKept<HabitDraft | null>(`studyaid.habit.${id}`);
  // Closed from here, the form gives the focus back to the button that opened it.
  const closed = useRef(false);
  const trackName = useCurriculum().data?.tracks.find((other) => other.id === track)?.name;
  const close = () => {
    closed.current = true;
    setDraft(null);
  };

  if (draft)
    return (
      <HabitForm
        draft={draft}
        onDraft={setDraft}
        track={track}
        submit={t("habits.save")}
        busy={write.isPending}
        onCancel={close}
        onSubmit={({ minutes = null, cue = null, track = null, ...next }) =>
          write.mutateAsync(() => api.changeHabit(id, { ...next, minutes, cue, track })).then(close, () => {})
        }
      />
    );
  return (
    <section aria-label={name} className="panel habit-card">
      {dialog}
      <div className="habit-head">
        <div className="item-text">
          <h2>{name}</h2>
          <p className="item-meta">
            {[cadenceText(definition.cadence), minutes && t("habits.minutesEach", { minutes }), trackName].filter(Boolean).join(" · ")}
          </p>
          {cue && <p className="item-meta">{cue}</p>}
        </div>
        <div className="row-actions">
          <ReadLink track={track} habit={id} />
          <Button className="button button-small button-ghost" autoFocus={closed.current} onClick={() => setDraft(draftOf(definition))}>
            {t("catalog:uiLabels.changeHabit")}
          </Button>
          <Button
            className="button button-small button-ghost"
            onClick={() =>
              ask({
                title: t("habits.retireTitle"),
                description: t("habits.retireDescription", { name }),
                confirm: t("habits.retire"),
                onConfirm: () => write.mutateAsync(() => api.retireHabit(id)).then(onRetired, () => {}),
              })
            }
          >
            {t("habits.retire")}
          </Button>
        </div>
      </div>
      <p className="habit-week">
        {t("habits.thisWeek", { done: week.done, target: week.target })}
        {week.minutesPlanned > 0 && (
          <span className="habit-hint">{t("habits.weekMinutes", { done: week.minutesDone, planned: week.minutesPlanned })}</span>
        )}
      </p>
      <Strip habit={habit} earliest={earliest} />
      {weeks.length > 0 && (
        <div className="habit-field">
          <h3>{t("habits.earlierWeeks")}</h3>
          <ul className="habit-weeks">
            {[...weeks].reverse().map(({ start, done, target }) => (
              <li key={start}>{t("habits.week", { start: shortDate(start), done, target })}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Each day a square of its own, never joined into a row of days; the last ones, from `earliest`, check and uncheck. */
function Strip({ habit: { id, strip }, earliest }: { habit: HabitView; earliest: string }) {
  const { t } = useTranslation("home");
  const write = useHabitWrite();
  const press = (day: string, mark: DayMark) =>
    write.isPending || write.mutate(() => (mark === "done" ? api.uncheckHabit(id, day) : api.checkHabit(id, day)));
  // A day before the habit has nothing to show, unless it can still be checked.
  const days = strip.filter(({ day, mark }) => mark !== "before" || day >= earliest);
  return (
    <div className="habit-field">
      <h3>{t("habits.lastDays")}</h3>
      <ol className="habit-strip rise-list">
        {days.map(({ day, mark }) => {
          const name = `${dayName(day)}: ${t(`habits.mark.${mark}`)}`;
          const look = { className: "habit-day", "data-mark": mark, "aria-label": name, title: name };
          return (
            <li key={day}>
              {day >= earliest ? (
                <button type="button" {...look} aria-pressed={mark === "done"} onClick={() => press(day, mark)} />
              ) : (
                <span role="img" {...look} />
              )}
            </li>
          );
        })}
      </ol>
      <p className="habit-hint">{t("habits.stripHint")}</p>
    </div>
  );
}
