import { useId, type ReactNode } from "react";
import "./Switch.css";

/**
 * The app's on/off control, used instead of every native checkbox for a setting: a row with the name on the left and
 * a pill toggle on the right. The whole row toggles it; a button with role="switch" takes Space and Enter itself.
 */
export function Switch(props: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  busy?: boolean;
  /** Before the name, such as an app's logo. */
  icon?: ReactNode;
  /** Between the name and the toggle, such as a state or a spinner. */
  children?: ReactNode;
}) {
  const { label, checked, onChange, disabled } = props;
  const id = useId();
  return (
    <label className="switch-row" data-disabled={disabled || undefined}>
      {props.icon}
      <span id={id} className="switch-label">
        {label}
      </span>
      {props.children}
      <button
        type="button"
        role="switch"
        data-action="switch"
        className="switch"
        aria-checked={checked}
        aria-labelledby={id}
        aria-busy={props.busy || undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      />
    </label>
  );
}
