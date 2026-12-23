import chevronIcon from "@fluentui/svg-icons/icons/chevron_down_20_regular.svg?raw";
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type Ref } from "react";
import "./Picker.css";
import { Icon } from "./Icon";
import { usePopup } from "./usePopup";
import { useTypeahead } from "./useTypeahead";

/** `lang`: the language of a name written in its own ("Français"), for a screen reader. */
export type Choice = { value: string; label: string; lang?: string };

/**
 * The app's drop-down, used instead of every native select (R5-02): the native select's popup follows Windows' light
 * theme and font, not ours. Focus stays on the button; the list follows it with the arrows and with what is typed,
 * Enter picks, Esc closes only the list.
 */
export function Picker(props: {
  label: string;
  /** For a `<label htmlFor>` next to it. */
  id?: string;
  value: string;
  choices: Choice[];
  disabled?: boolean;
  onChange: (value: string) => void;
  /** Before the list shows: read the choices again. */
  onOpen?: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  /** The id of a hint that describes the choice. */
  describedBy?: string;
  /** Shown while the value is none of the choices. */
  placeholder?: string;
  invalid?: boolean;
  /** Keys while the list is closed, before its own: a card's Enter saves rather than opens. */
  onKeyDown?: (event: KeyboardEvent) => void;
}) {
  const { label, value, choices, onChange } = props;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const find = useTypeahead(choices.map((choice) => choice.label));
  const chosen = choices.findIndex((c) => c.value === value);

  usePopup(open, () => setOpen(false), root, list);
  const go = (index: number) => {
    setActive(index);
    list.current?.children[index]?.scrollIntoView?.({ block: "nearest" });
  };
  useLayoutEffect(() => {
    if (open) go(active);
  }, [open]);

  const show = (at = Math.max(0, chosen)) => {
    props.onOpen?.();
    setActive(at);
    setOpen(true);
  };
  const pick = (index: number) => {
    setOpen(false);
    const choice = choices[index];
    if (choice && choice.value !== value) onChange(choice.value);
  };
  const keys = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!open) props.onKeyDown?.(event);
    if (event.defaultPrevented) return;
    const found = find(event, open ? active : chosen);
    if (!open) {
      if (step || found !== -1 || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        show(found === -1 ? undefined : found);
      }
      return;
    }
    if (step) go(Math.min(choices.length - 1, Math.max(0, active + step)));
    else if (found !== -1) go(found);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(choices.length - 1);
    else if (event.key === "Enter" || event.key === " ") pick(active);
    else if (event.key === "Escape") {
      // The list only: the view's own Esc must not leave the page too.
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Tab") setOpen(false);
    else return;
    event.preventDefault();
  };

  return (
    <div className="picker" ref={root} data-action="picker">
      <button
        ref={props.buttonRef}
        id={props.id}
        type="button"
        className="picker-button"
        // ARIA's select-only combobox: a button can't own `aria-activedescendant`, and its choice is read as the value.
        role="combobox"
        aria-label={label}
        aria-describedby={props.describedBy}
        aria-invalid={props.invalid || undefined}
        // A long choice ends in an ellipsis: the pointer shows it whole.
        title={choices[chosen]?.label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        disabled={props.disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={keys}
      >
        <span className="picker-value" lang={choices[chosen]?.lang}>
          {choices[chosen]?.label ?? props.placeholder ?? ""}
        </span>
        <Icon svg={chevronIcon} className="picker-chevron" />
      </button>
      {open && (
        <ul ref={list} className="popup picker-list" role="listbox" id={id} aria-label={label}>
          {choices.map((choice, index) => (
            <li
              key={choice.value}
              id={`${id}-${index}`}
              role="option"
              lang={choice.lang}
              aria-selected={index === chosen}
              className={index === active ? "active" : undefined}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(index)}
            >
              {choice.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
