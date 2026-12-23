import moreIcon from "@fluentui/svg-icons/icons/more_horizontal_20_regular.svg?raw";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "./Button";
import { Icon } from "./Icon";
import "./Menu.css";
import { usePopup } from "./usePopup";
import { useTypeahead } from "./useTypeahead";

export interface MenuItem {
  label: string;
  /** A Fluent icon, `?raw`. */
  icon?: string;
  disabled?: boolean;
  onSelect: () => void;
}

/** The "⋯" button and the actions it opens. Arrows, Home, End and typing move through them, Enter picks, Esc closes. The
 * focus is back on the button before the action runs, so a dialog it opens gives it back there too. */
export function Menu({ label, items, disabled }: { label: string; items: MenuItem[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const usable = items.filter((item) => !item.disabled);
  const find = useTypeahead(usable.map((item) => item.label));
  usePopup(open, () => setOpen(false), root, menu);

  const entries = () => [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]:enabled") ?? [])];
  useEffect(() => {
    if (open) entries()[0]?.focus();
  }, [open]);
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const keys = (event: KeyboardEvent) => {
    if (!open) {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      return setOpen(true);
    }
    // The next Tab stop is the one after the button.
    if (event.key === "Tab") return close();
    const all = entries();
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") {
      // The menu only, not what is under it.
      event.stopPropagation();
      close();
    } else {
      const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key] ?? find(event, at);
      if (to === -1 && !["ArrowUp", "End"].includes(event.key)) return;
      all.at(to % all.length)?.focus();
    }
    event.preventDefault();
  };

  return (
    <div className="menu" ref={root} onKeyDown={keys} data-action="menu">
      <Button
        ref={button}
        className="button button-ghost button-icon"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Icon svg={moreIcon} />
      </Button>
      {open && (
        <div ref={menu} className="popup menu-list" role="menu" aria-label={label}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="menu-item"
              disabled={item.disabled}
              // One entry lit at a time, whichever of the pointer and the keyboard moved last.
              onMouseEnter={(event) => event.currentTarget.focus()}
              onClick={() => {
                close();
                item.onSelect();
              }}
            >
              {item.icon && <Icon svg={item.icon} />}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
