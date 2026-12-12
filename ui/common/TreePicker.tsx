import chevronIcon from "@fluentui/svg-icons/icons/chevron_down_20_regular.svg?raw";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { Tree } from "./Tree";
import "./Picker.css";
import "./Tree.css";
import { Icon } from "./Icon";

/** `path`: the entry's place as the button and a search show it (`TechSed › Corresur`). */
export type TreeChoice = { value: string; name: string; path: string; depth: number };

/**
 * A drop-down whose list is a searchable tree (the Labels dialog's rows): the button shows the chosen path, the
 * panel opens under it in the flow, with a search that can also name a new entry. Esc closes only the panel.
 */
export function TreePicker(props: {
  label: string;
  id?: string;
  value: string;
  /** The chosen entry as the button shows it (`TechSed › Corresur`), a new one too. */
  shown: string;
  choices: TreeChoice[];
  searchLabel: string;
  /** The button that takes the search as a new entry; none: only existing entries. */
  newLabel?: (query: string) => string;
  onChange: (value: string) => void;
  onOpen?: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  invalid?: boolean;
  /** Keys while the panel is closed, before its own: a card's Enter saves rather than opens. */
  onKeyDown?: (event: KeyboardEvent) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const pointer = useRef(false);
  const panel = useId();

  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => root.current?.contains(event.target as Node) || setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const show = () => {
    props.onOpen?.();
    setQuery("");
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const pick = (value: string) => {
    if (value !== props.value) props.onChange(value);
  };

  const typed = query.trim().toLowerCase();
  const found = props.choices.filter(
    (choice) => !typed || choice.value.toLowerCase().includes(typed) || choice.name.toLowerCase().includes(typed),
  );
  const offerNew =
    props.newLabel &&
    typed &&
    !props.choices.some((choice) => choice.value.toLowerCase() === typed || choice.name.toLowerCase() === typed);

  const panelKeys = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      // The panel only: the view's own Esc must not leave the page too.
      event.stopPropagation();
      event.preventDefault();
      close();
    } else if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type !== "search") {
      event.preventDefault();
      close();
    }
  };

  return (
    <div className="picker" ref={root} data-action="tree-picker">
      <button
        ref={(node) => {
          button.current = node;
          if (typeof props.buttonRef === "function") props.buttonRef(node);
          else if (props.buttonRef) (props.buttonRef as { current: HTMLButtonElement | null }).current = node;
        }}
        id={props.id}
        type="button"
        className="picker-button"
        role="combobox"
        aria-label={props.label}
        aria-invalid={props.invalid || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panel : undefined}
        title={props.shown}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(event) => {
          props.onKeyDown?.(event);
          if (event.defaultPrevented || open) return;
          if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            show();
          }
        }}
      >
        <span className="picker-value">{props.shown}</span>
        <Icon svg={chevronIcon} className="picker-chevron" />
      </button>
      {open && (
        <div
          id={panel}
          className="tree-picker"
          role="dialog"
          aria-label={props.label}
          onKeyDown={panelKeys}
          onPointerDown={() => (pointer.current = true)}
          onChange={() => {
            // A click picks and closes; the arrows walk the radios without closing.
            if (pointer.current) close();
            pointer.current = false;
          }}
        >
          <input
            type="search"
            className="tree-picker-search"
            aria-label={props.searchLabel}
            placeholder={props.searchLabel}
            autoFocus
            value={query}
            onChange={(event) => {
              event.stopPropagation();
              setQuery(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                const radios = root.current?.querySelectorAll<HTMLInputElement>(".tree input");
                (Array.from(radios ?? []).find((radio) => radio.checked) ?? radios?.[0])?.focus();
              } else if (event.key === "Enter") {
                event.preventDefault();
                if (offerNew) pick(query.trim());
                else if (found[0]) pick(found[0].value);
                close();
              }
            }}
          />
          {offerNew && (
            <button
              type="button"
              className="link tree-picker-new"
              onClick={() => {
                pick(query.trim());
                close();
              }}
            >
              {props.newLabel!(query.trim())}
            </button>
          )}
          <Tree
            label={props.label}
            single
            onToggle={pick}
            // A search lists its matches flat, each by its whole path: two folders may share a name.
            items={found.map((choice) => ({
              value: choice.value,
              name: typed ? choice.path : choice.name,
              depth: typed ? 0 : choice.depth,
              state: choice.value === props.value,
            }))}
          />
        </div>
      )}
    </div>
  );
}
