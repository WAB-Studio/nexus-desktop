import { useId } from "react";
import { useTranslation } from "react-i18next";
import {
  CADENCE_KINDS,
  MAX_HABIT_CUE,
  MAX_HABIT_MINUTES,
  MAX_HABIT_NAME,
  type HabitDefinition,
  type Weekday,
} from "studyaid-client/habits";
import { syllabusPart } from "studyaid-client/programs";
import { Button } from "../../common/Button";
import { NumberField } from "../../common/NumberField";
import { Picker } from "../../common/Picker";
import { RadioGroup } from "../../common/RadioGroup";
import { Switch } from "../../common/Switch";
import { TextField } from "../../common/TextBox";
import { useCurriculum } from "../curriculum/useCurriculum";
import { weekdayName } from "../lib/time";
import { definitionOf, type HabitDraft } from "./habitDraft";
import "./habits.css";

const WEEK: Weekday[] = [1, 2, 3, 4, 5, 6, 7];

export function HabitForm(props: {
  draft: HabitDraft;
  onDraft: (draft: HabitDraft) => void;
  /** The track it has now, offered even if it is no longer active. */
  track?: string;
  submit: string;
  busy: boolean;
  onSubmit: (definition: HabitDefinition) => void;
  onCancel: () => void;
}) {
  const { draft, busy } = props;
  const { t } = useTranslation("home");
  const { data: curriculum } = useCurriculum();
  const id = useId();
  const tracks = (curriculum ? syllabusPart(curriculum).tracks : []).filter((track) => track.active || track.id === props.track);
  const definition = definitionOf(draft);
  const change = (next: Partial<HabitDraft>) => props.onDraft({ ...draft, ...next });

  return (
    <form
      className="panel habit-form rise"
      onSubmit={(event) => {
        event.preventDefault();
        if (definition && !busy) props.onSubmit(definition);
      }}
    >
      <div className="habit-field">
        <label htmlFor={`${id}-name`}>{t("habits.form.name")}</label>
        <TextField
          id={`${id}-name`}
          autoFocus
          maxLength={MAX_HABIT_NAME}
          placeholder={t("habits.form.namePlaceholder")}
          value={draft.name}
          onChange={(event) => change({ name: event.target.value })}
        />
      </div>
      <div className="habit-field">
        <span className="habit-legend">{t("habits.form.cadence")}</span>
        <RadioGroup
          inline
          label={t("habits.form.cadence")}
          value={draft.kind}
          choices={CADENCE_KINDS.map((kind) => ({ value: kind, label: t(`habits.form.kind.${kind}`) }))}
          onChange={(kind) => change({ kind })}
        />
        {draft.kind === "per_week" && (
          <>
            <div className="habit-times rise">
              <Picker
                label={t("habits.form.timesAWeek")}
                value={String(draft.perWeek)}
                choices={WEEK.map((times) => ({ value: String(times), label: String(times) }))}
                onChange={(times) => change({ perWeek: Number(times) })}
              />
              <span aria-hidden>{t("habits.form.timesAWeek")}</span>
            </div>
            <p className="habit-hint rise">{t("habits.form.slackHint")}</p>
          </>
        )}
        {draft.kind === "weekdays" && (
          <div role="group" aria-label={t("habits.form.kind.weekdays")} className="habit-days rise-list">
            {WEEK.map((day) => (
              <label key={day}>
                <input
                  type="checkbox"
                  className="check"
                  checked={draft.days.includes(day)}
                  onChange={() => change({ days: WEEK.filter((other) => draft.days.includes(other) !== (other === day)) })}
                />
                {weekdayName(day)}
              </label>
            ))}
          </div>
        )}
      </div>
      <div className="habit-field">
        <label htmlFor={`${id}-minutes`}>{t("habits.form.minutes")}</label>
        <NumberField
          id={`${id}-minutes`}
          min={1}
          max={MAX_HABIT_MINUTES}
          placeholder="10"
          value={draft.minutes}
          onChange={(minutes) => change({ minutes })}
        />
      </div>
      <div className="habit-field">
        <label htmlFor={`${id}-cue`}>{t("habits.form.cue")}</label>
        <TextField
          id={`${id}-cue`}
          aria-describedby={`${id}-cue-hint`}
          maxLength={MAX_HABIT_CUE}
          placeholder={t("habits.form.cuePlaceholder")}
          value={draft.cue}
          onChange={(event) => change({ cue: event.target.value })}
        />
        <p id={`${id}-cue-hint`} className="habit-hint">
          {t("habits.form.cueHint")}
        </p>
      </div>
      {tracks.length > 0 && (
        <div className="habit-field">
          <label htmlFor={`${id}-track`}>{t("habits.form.track")}</label>
          <div className="habit-track">
            <Picker
              id={`${id}-track`}
              label={t("habits.form.track")}
              value={draft.track}
              choices={[{ value: "", label: t("habits.form.noTrack") }, ...tracks.map(({ id, name }) => ({ value: id, label: name }))]}
              onChange={(track) => change({ track, ...(!draft.studyChosen && { study: track !== "" }) })}
            />
          </div>
        </div>
      )}
      <Switch label={t("habits.form.study")} checked={draft.study} onChange={(study) => change({ study, studyChosen: true })} />
      <div className="row-actions">
        <Button type="submit" className="button button-small button-primary" disabled={!definition} pending={busy}>
          {props.submit}
        </Button>
        <Button className="button button-small button-ghost" onClick={props.onCancel}>
          {t("habits.cancel")}
        </Button>
      </div>
    </form>
  );
}
