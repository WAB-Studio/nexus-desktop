import type { ComponentProps, CSSProperties } from "react";
import "./Slider.css";

/** A place along a length (a recording): the browser's range, so the arrows, Page Up and Down, Home and End move it. */
export function Slider({
  label,
  value,
  max,
  valueText,
  onChange,
  ...rest
}: {
  label: string;
  value: number;
  max: number;
  /** The value as it is read: `0:12`. */
  valueText?: string;
  onChange: (value: number) => void;
} & Pick<ComponentProps<"input">, "step" | "disabled">) {
  return (
    <input
      {...rest}
      type="range"
      className="slider"
      data-action="slider"
      style={{ "--done": `${max > 0 ? (Math.min(value, max) / max) * 100 : 0}%` } as CSSProperties}
      aria-label={label}
      aria-valuetext={valueText}
      min={0}
      max={max}
      value={value}
      onChange={(event) => onChange(event.target.valueAsNumber)}
    />
  );
}
