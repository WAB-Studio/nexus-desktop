import { useId, type ReactNode } from "react";
import "./common.css";
import "./RadioGroup.css";

export interface Option<T extends string> {
  value: T;
  /** Its text, or what it shows (a formula, several lines). */
  label: ReactNode;
  /** Its accessible name, when what it shows gives none (a formula). */
  name?: string;
  /** Once it is graded: the row is marked. */
  tone?: "right" | "wrong";
  /** At its end ("Your answer"). */
  note?: ReactNode;
}

/**
 * A short one-of-many choice (2 to 5 options), every option in sight: the themed `.check` radio and its name per row,
 * as the labels dialog draws them. Native radios sharing a name, so the arrow keys move the choice.
 */
export function RadioGroup<T extends string>(props: {
  /** The group's accessible name; the visible title is the caller's, as with `Picker`. */
  label: string;
  /** `""`: none yet. */
  value: T | "";
  choices: Option<T>[];
  /** One after another on a line, for short names. */
  inline?: boolean;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const { label, value, choices, onChange, disabled } = props;
  const name = useId();
  return (
    <div className={props.inline ? "radio-group radio-group-inline" : "radio-group"} role="radiogroup" aria-label={label} data-action="radio-group">
      {choices.map((choice) => (
        <div key={choice.value} className="radio-row" data-tone={choice.tone}>
          <label className="radio-choice">
            <input
              type="radio"
              className="check"
              name={name}
              checked={choice.value === value}
              disabled={disabled}
              aria-label={choice.name}
              aria-describedby={choice.note ? `${name}-${choice.value}` : undefined}
              onChange={() => onChange(choice.value)}
            />
            <div className="radio-label">{choice.label}</div>
          </label>
          {choice.note && (
            <div id={`${name}-${choice.value}`} className="radio-note">
              {choice.note}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
