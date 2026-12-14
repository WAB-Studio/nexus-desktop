import moreIcon from "@fluentui/svg-icons/icons/more_horizontal_20_regular.svg?raw";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import "./MoreMenu.css";
import { Icon } from "../common/Icon";

export type MenuItem = {
  label: string;
  /** What it starts; a promise keeps the "⋯" button busy until it ends. */
  onSelect: () => unknown;
  /** Asks first, inside the menu: the question and its confirming button. */
  confirm?: { ask: string; yes: string };
  /** It can't be undone: shown in the danger color, after a divider, last. */
  danger?: boolean;
};

/**
 * The "⋯" button and its menu, opened under the button's right edge so it stays inside the window. Arrows move
 * through the items, Enter picks, Esc closes and gives the focus back to the button.
 */
export function MoreMenu({ label, items }: { label: string; items: MenuItem[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<MenuItem | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const selecting = useAction(async (item: MenuItem) => {
    await item.onSelect();
  });

  const close = () => {
    setOpen(false);
    setAsking(null);
    button.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>("[role=menuitem], button")?.focus();
    const away = (event: MouseEvent) => {
      if (root.current?.contains(event.target as Node)) return;
      setOpen(false);
      setAsking(null);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open, asking]);

  const keys = (event: KeyboardEvent) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      // Esc here is the menu's, not the detail's "back to the list".
      event.stopPropagation();
      return close();
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step || !open || asking) return;
    event.preventDefault();
    const all = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[(at + step + all.length) % all.length]?.focus();
  };
  const pick = (item: MenuItem) => {
    if (item.confirm) return setAsking(item);
    close();
    void selecting.run(item);
  };

  if (items.length === 0) return null;
  return (
    <div className="more-menu" ref={root} onKeyDown={keys}>
      <Button
        ref={button}
        className="meetings-icon-button more-menu-button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        pending={selecting.pending}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {!selecting.pending && <Icon svg={moreIcon} />}
      </Button>
      {open &&
        (asking?.confirm ? (
          <div ref={menu} className="more-menu-list more-menu-asking" role="group" aria-label={asking.confirm.ask}>
            <p className="more-menu-ask">{asking.confirm.ask}</p>
            <div className="more-menu-confirm">
              <button className="row-button" onClick={() => setAsking(null)}>
                {t("window.cancel")}
              </button>
              <button
                className={asking.danger ? "row-button more-menu-yes-danger" : "row-button"}
                onClick={() => {
                  close();
                  void selecting.run(asking);
                }}
              >
                {asking.confirm.yes}
              </button>
            </div>
          </div>
        ) : (
          <div ref={menu} className="more-menu-list" role="menu" aria-label={label}>
            {[...items.filter((item) => !item.danger), ...items.filter((item) => item.danger)].map((item, at, all) => (
              <button
                key={item.label}
                role="menuitem"
                className={[
                  "more-menu-item",
                  item.danger && "more-menu-danger",
                  item.danger && !all[at - 1]?.danger && at > 0 && "more-menu-divided",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => pick(item)}
              >
                {item.label}
              </button>
            ))}
          </div>
        ))}
    </div>
  );
}
