import dismissIcon from "@fluentui/svg-icons/icons/dismiss_12_regular.svg?raw";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";
import "./Tabs.css";
import { useReorder } from "./useReorder";

export interface Tab {
  value: string;
  /** Its name, with what goes before or after it (an icon, a count). */
  label: ReactNode;
  /** The tooltip: a file's whole path. */
  title?: string;
  /** One the person opened (a file): `onClose` closes it and `onMove` moves it among the others like it. */
  closable?: boolean;
  /** Unsaved: a dot where its ✕ is. */
  dirty?: boolean;
  tone?: "warning";
}

const tabId = (tabs: string, value: string) => `${tabs}-tab-${value}`;
const panelId = (tabs: string, value: string) => `${tabs}-panel-${value}`;

/**
 * A row of tabs; each one's content goes in a `TabPanel`, anywhere. The arrows, Home and End choose, Delete or a middle
 * click closes, and dragging or Alt with the arrows moves. `segmented` for views of one thing, `underline` for the
 * rest. Too many to fit, they scroll sideways.
 */
export function Tabs(props: {
  /** Its panels' `tabs`; one in the page. */
  id: string;
  label: string;
  tabs: Tab[];
  value: string;
  onChange: (value: string) => void;
  onClose?: (value: string) => void;
  /** `value` goes to where `to` is. */
  onMove?: (value: string, to: string) => void;
  look?: "underline" | "segmented";
}) {
  const { id, tabs, value, onChange, onClose } = props;
  const { t } = useTranslation();
  // A tab closed from the keyboard leaves the focus on the one that takes its place.
  const follow = useRef(false);
  const own = tabs.filter((tab) => tab.closable).map((tab) => tab.value);
  const reorder = useReorder(own, (order, moved) => props.onMove?.(moved, own[order.indexOf(moved)]), "x");

  useLayoutEffect(() => {
    const active = document.getElementById(tabId(id, value));
    // The bar alone scrolls to it: what the tabs are in stays where it was.
    const bar = active?.parentElement;
    if (bar) bar.scrollLeft = Math.min(active!.offsetLeft, Math.max(bar.scrollLeft, active!.offsetLeft + active!.offsetWidth - bar.clientWidth));
    if (follow.current) active?.focus();
    follow.current = false;
  }, [id, value]);

  const keys = (event: KeyboardEvent, tab: Tab) => {
    if (event.altKey || event.ctrlKey || event.shiftKey) return;
    const at = tabs.indexOf(tab);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: -1 }[event.key];
    if (to !== undefined) {
      const next = tabs.at(to % tabs.length)!;
      onChange(next.value);
      document.getElementById(tabId(id, next.value))?.focus();
    } else if (event.key === "Delete" && tab.closable) {
      follow.current = true;
      onClose?.(tab.value);
    } else return;
    event.preventDefault();
  };

  return (
    <div
      role="tablist"
      aria-label={props.label}
      className={`tabs tabs-${props.look ?? "underline"}`}
      data-action="tabs"
      {...(own.length > 0 && reorder.listProps)}
    >
      {tabs.map((tab) => {
        const chosen = tab.value === value;
        const place = own.indexOf(tab.value);
        const drag = tab.closable && reorder.itemProps(tab.value);
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            id={tabId(id, tab.value)}
            className={["tab", tab.tone && `tab-${tab.tone}`, tab.closable && "tab-closable"].filter(Boolean).join(" ")}
            aria-selected={chosen}
            // Only the chosen one's panel is sure to be there.
            aria-controls={chosen ? panelId(id, tab.value) : undefined}
            aria-keyshortcuts={tab.closable ? "Delete Alt+ArrowLeft Alt+ArrowRight" : undefined}
            tabIndex={chosen ? 0 : -1}
            title={tab.title}
            data-drop={tab.closable ? reorder.dropAt(place) : undefined}
            data-dragging={reorder.dragging === tab.value || undefined}
            {...drag}
            onClick={() => onChange(tab.value)}
            onKeyDown={(event) => {
              if (drag) drag.onKeyDown(event);
              if (!event.defaultPrevented) keys(event, tab);
            }}
            // A middle press would start scrolling by itself.
            onMouseDown={(event) => event.button === 1 && event.preventDefault()}
            onAuxClick={(event) => event.button === 1 && tab.closable && onClose?.(tab.value)}
          >
            {tab.label}
            {tab.closable && (
              // For the pointer: a tab holds no other control, and the keyboard has Delete.
              <span
                className="tab-close"
                title={t(tab.dirty ? "common.unsaved" : "common.close")}
                data-dirty={tab.dirty || undefined}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose?.(tab.value);
                }}
              >
                {tab.dirty && <span className="tab-dirty" role="img" aria-label={t("common.unsaved")} />}
                <Icon svg={dismissIcon} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** What the tab `value` of the `Tabs` named `tabs` shows. */
export function TabPanel(props: {
  tabs: string;
  value: string;
  shown: boolean;
  /** Hidden, it stays mounted and its effects go on: from its first showing (`visited`), or from the start. */
  keep?: "visited" | "always";
  /** `false` when its content starts with something that takes the focus. */
  focusable?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { shown, keep, focusable = true } = props;
  const [mounted, setMounted] = useState(shown || keep === "always");
  if (shown && !mounted) setMounted(true);
  if (!shown && !(keep && mounted)) return null;
  return (
    <div
      role="tabpanel"
      id={panelId(props.tabs, props.value)}
      aria-labelledby={tabId(props.tabs, props.value)}
      className={["tab-panel", props.className].filter(Boolean).join(" ")}
      tabIndex={focusable ? 0 : undefined}
      hidden={!shown}
    >
      {props.children}
    </div>
  );
}
