import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DateField } from "./DateField";
import { joinMoment, parseTime, splitMoment } from "./dates";
import "./DateField.css";

/**
 * The app's date-and-time field, used instead of every native `datetime-local`: the shared `DateField` and the time
 * typed as 24-hour `hh:mm`. Passes on the local moment in Unix ms once both are valid.
 */
export function DateTimeField(props: {
  id?: string;
  label?: string;
  /** Unix ms, or null while there is none. */
  value: number | null;
  onChange: (ms: number) => void;
  onEnter?: () => void;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const [initialDay, initialTime] = props.value === null ? ["", ""] : splitMoment(props.value);
  const [day, setDay] = useState(initialDay);
  const [time, setTime] = useState(initialTime);
  const [badTime, setBadTime] = useState(false);
  const errorId = `${props.id ?? "time"}-time-error`;

  const take = (nextDay: string, nextTime: string) => {
    const parsed = parseTime(nextTime);
    if (nextDay && parsed) props.onChange(joinMoment(nextDay, parsed));
  };

  return (
    <span className="date-time" role="group" aria-label={props.label}>
      <DateField
        id={props.id}
        label={props.label && t("common.date.day")}
        value={day}
        disabled={props.disabled}
        autoFocus={props.autoFocus}
        onEnter={props.onEnter}
        onChange={(next) => {
          setDay(next);
          take(next, time);
        }}
      />
      <span className="date-field">
        <input
          className="date-box date-input time-input"
          value={time}
          placeholder={t("common.date.parts.time")}
          inputMode="numeric"
          aria-label={t("common.date.time")}
          aria-invalid={badTime}
          aria-describedby={badTime ? errorId : undefined}
          disabled={props.disabled}
          onChange={(event) => {
            setTime(event.target.value);
            setBadTime(false);
            take(day, event.target.value);
          }}
          onBlur={() => {
            const parsed = parseTime(time);
            setBadTime(time.trim() !== "" && !parsed);
            if (parsed) setTime(parsed);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !props.onEnter) return;
            event.preventDefault();
            if (parseTime(time)) props.onEnter();
          }}
        />
        {badTime && (
          <span id={errorId} className="date-error" role="alert">
            {t("common.date.errors.time", { format: t("common.date.parts.time") })}
          </span>
        )}
      </span>
    </span>
  );
}
