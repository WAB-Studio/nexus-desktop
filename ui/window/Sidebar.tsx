import { useEffect, useRef, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { isRecording, useNow } from "../meetings/live";
import { TestMcpBadge } from "../testing/TestMcpBadge";
import { brandLogo, expandIcon, iconFor, logoFor, toggleIcon } from "./icons";
import { moveFocus } from "./keys";
import type { SidebarMode } from "./sidebarMode";
import { UpdateReady } from "./UpdateReady";
import { useReorder } from "../common/useReorder";
import { useAction } from "../common/useAction";
import "./sidebar.css";

export interface SidebarItem {
  id: string;
  label: string;
}

interface Props {
  /** Native views over the apps (Home, Inbox…), the apps, and the native views at the foot (Settings). */
  top: SidebarItem[];
  modules: SidebarItem[];
  foot: SidebarItem[];
  /** A count beside an entry, by id (the Inbox's pending deliveries). */
  counts: Record<string, number>;
  selected: string;
  onSelect: (id: string) => void;
  /** The apps' new order, after a drag or Alt+Up/Down. */
  onReorder: (order: string[]) => Promise<unknown>;
  mode: SidebarMode;
  onToggle: () => void;
  ref: Ref<HTMLElement>;
}

export function Sidebar({ top, modules, foot, counts, selected, onSelect, onReorder, mode, onToggle, ref }: Props) {
  const { t } = useTranslation();
  const ids = modules.map(({ id }) => id);
  const [announcement, setAnnouncement] = useState("");
  // The app moved with the keyboard keeps the focus once the new order arrives.
  const keepFocus = useRef<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  // One order saved at a time: a move meanwhile would start from the order before it.
  const saving = useAction((order: string[]) => onReorder(order));
  const reorder = useReorder(ids, (order, id) => {
    if (saving.pending) return;
    keepFocus.current = id;
    void saving.run(order);
  });
  useEffect(() => {
    const id = keepFocus.current;
    const at = ids.indexOf(id ?? "");
    if (!id || at === -1) return;
    keepFocus.current = null;
    list.current?.querySelector<HTMLElement>(`[data-id="${id}"]`)?.focus();
    const name = modules[at].label;
    setAnnouncement(t("window.moved", { name, position: at + 1, count: ids.length }));
  }, [ids.join()]);
  const recording = useNow().some(isRecording);
  const rail = mode === "rail";
  const toggle = t(`window.sidebarToggle.${mode}`);
  const toggleButton = (
    <button
      type="button"
      className="sidebar-toggle"
      aria-label={toggle}
      aria-keyshortcuts="Control+B"
      title={toggle}
      onClick={onToggle}
    >
      <span className="sidebar-icon" aria-hidden dangerouslySetInnerHTML={{ __html: rail ? expandIcon : toggleIcon }} />
    </button>
  );
  const item = ({ id, label }: SidebarItem, index?: number) => {
    const logo = logoFor(id);
    const count = counts[id] ?? 0;
    const app = index !== undefined;
    return (
      <li key={id} data-drop={app ? reorder.dropAt(index) : undefined}>
        <button
          type="button"
          data-item
          data-id={id}
          {...(app && reorder.itemProps(id))}
          aria-keyshortcuts={app ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
          data-dragging={reorder.dragging === id || undefined}
          className="sidebar-item"
          aria-current={id === selected ? "page" : undefined}
          // The native tooltip, not a styled one: the OS draws it over the website's webview, which covers any HTML.
          title={label}
          onClick={() => onSelect(id)}
        >
          {logo ? (
            // Full, the label beside it already names the button; in the rail the icon carries the name.
            <img className="logo" src={logo} alt={rail ? label : ""} />
          ) : (
            // Bundled Fluent SVGs, never outside markup.
            <span
              className="sidebar-icon"
              {...(rail ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
              dangerouslySetInnerHTML={{ __html: iconFor(id) }}
            />
          )}
          {!rail && <span className="sidebar-label">{label}</span>}
          {count > 0 && <span className="sidebar-count mono">{count}</span>}
          {id === "meetings" && recording && (
            <span className="sidebar-dot" role="img" aria-label={t("meetings.status.recording")} />
          )}
        </button>
      </li>
    );
  };
  return (
    <nav ref={ref} className="sidebar" aria-label={t("window.sidebar")} aria-keyshortcuts="F6" onKeyDown={moveFocus}>
      <div className="sidebar-brand">
        {!rail && (
          <>
            <img className="sidebar-brand-logo" src={brandLogo} alt="" />
            <span className="sidebar-label sidebar-name">{t("app.name")}</span>
          </>
        )}
        {toggleButton}
      </div>
      <ul className="sidebar-list">{top.map((entry) => item(entry))}</ul>
      {modules.length > 0 && (
        <>
          {/* In the rail the heading keeps its name for screen readers and shows a short line instead. */}
          <h2 className="sidebar-group">
            <span className="sidebar-label">{t("window.apps")}</span>
          </h2>
          <ul ref={list} className="sidebar-list" aria-busy={saving.pending || undefined} {...reorder.listProps}>

            {modules.map((module, index) => item(module, index))}
          </ul>
          <p className="sidebar-announce" aria-live="polite">
            {announcement}
          </p>
        </>
      )}
      <div className="sidebar-foot">
        <TestMcpBadge />
        <UpdateReady rail={rail} />
        <ul className="sidebar-list">{foot.map((entry) => item(entry))}</ul>
      </div>
    </nav>
  );
}
