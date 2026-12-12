import { useId } from "react";
import "./common.css";
import "./RadioGroup.css";

/**
 * A short one-of-many choice (2 to 5 options), every option in sight: the themed `.check` radio and its name per row,
 * as the labels dialog draws them. Native radios sharing a name, so the arrow keys move the choice.
 */
export function RadioGroup<T extends string>(props: {
  /** The group's accessible name; the visible title is the caller's, as with `Picker`. */
  label: string;
  value: T;
  choices: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const { label, value, choices, onChange, disabled } = props;
  const name = useId();
  return (
    <div className="radio-group" role="radiogroup" aria-label={label} data-action="radio-group">
      {choices.map((choice) => (
        <label key={choice.value} className="radio-row">
          <input
            type="radio"
            className="check"
            name={name}
            checked={choice.value === value}
            disabled={disabled}
            onChange={() => onChange(choice.value)}
          />
          {choice.label}
        </label>
      ))}
    </div>
  );
}
