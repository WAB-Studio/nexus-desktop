import downIcon from "@fluentui/svg-icons/icons/chevron_down_12_regular.svg?raw";
import upIcon from "@fluentui/svg-icons/icons/chevron_up_12_regular.svg?raw";
import { useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import "./NumberField.css";
import { TextField } from "./TextBox";

/**
 * A number between two, typed (with a comma or a point) or changed with the arrows and its two small buttons. `onChange`
 * gets `null` for an empty box and `NaN` while what is typed is not a number it takes; leaving the box puts one out of
 * range, or between two steps, at the nearest it takes.
 */
export function NumberField(props: {
  value: number | null;
  onChange: (value: number | null) => void;
  min: number;
  max: number;
  step?: number;
  /** Its name, when no `<label htmlFor>` gives it one. */
  label?: string;
  id?: string;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const { value, onChange, min, max, step = 1 } = props;
  const { i18n } = useTranslation();
  const write = (number: number | null) =>
    number === null || Number.isNaN(number) ? "" : new Intl.NumberFormat(i18n.language, { useGrouping: false }).format(number);
  const nearest = (number: number) => {
    const steps = Math.round((Math.min(max, Math.max(min, number)) - min) / step);
    // Without the tail of decimals of 0.1 + 0.2.
    return Number((min + steps * step).toFixed(6));
  };
  const read = (text: string) => {
    if (!text.trim()) return null;
    const number = Number(text.trim().replace(",", "."));
    return nearest(number) === number ? number : NaN;
  };
  const [text, setText] = useState(() => write(value));
  // What the text says; a `value` that differs came from outside.
  const [said, setSaid] = useState(value);
  if (!Object.is(said, value)) {
    setSaid(value);
    setText(write(value));
  }
  const change = (next: string) => {
    const number = read(next);
    setText(next);
    setSaid(number);
    if (!Object.is(number, value)) onChange(number);
  };
  const typed = Number(text.trim().replace(",", "."));
  const go = (by: number) => change(write(text.trim() && !Number.isNaN(typed) ? nearest(typed + by * step) : min));
  const keys = (event: KeyboardEvent) => {
    const by = { ArrowUp: 1, ArrowDown: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    go(by);
  };
  return (
    <span className="number-field" data-action="number-field">
      <TextField
        id={props.id}
        role="spinbutton"
        inputMode="decimal"
        autoComplete="off"
        aria-label={props.label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value === null || Number.isNaN(value) ? undefined : value}
        aria-invalid={Number.isNaN(read(text)) || undefined}
        placeholder={props.placeholder}
        autoFocus={props.autoFocus}
        disabled={props.disabled}
        value={text}
        onChange={(event) => change(event.target.value)}
        onBlur={() => Number.isNaN(read(text)) && !Number.isNaN(typed) && change(write(nearest(typed)))}
        onKeyDown={keys}
      />
      {/* For the pointer: the keyboard has the arrows. */}
      <span className="number-steps" aria-hidden>
        {[1, -1].map((by) => (
          <button key={by} type="button" tabIndex={-1} disabled={props.disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => go(by)}>
            <Icon svg={by > 0 ? upIcon : downIcon} />
          </button>
        ))}
      </span>
    </span>
  );
}
