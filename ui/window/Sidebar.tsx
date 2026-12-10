import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { isRecording, useNow } from "../meetings/live";
import { TestMcpBadge } from "../testing/TestMcpBadge";
import { brandLogo, iconFor, logoFor, toggleIcon } from "./icons";
import { moveFocus } from "./keys";
import type { SidebarMode } from "./sidebarMode";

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
  mode: SidebarMode;
  onToggle: () => void;
  ref: Ref<HTMLElement>;
}

export function Sidebar({ top, modules, foot, counts, selected, onSelect, mode, onToggle, ref }: Props) {
  const { t } = useTranslation();
  const recording = useNow().some(isRecording);
  const toggle = t(`window.sidebarToggle.${mode}`);
  const toggleButton = (className: string) => (
    <button
      type="button"
      className={className}
      aria-label={toggle}
      aria-keyshortcuts="Control+B"
      title={toggle}
      onClick={onToggle}
    >
      {className === "sidebar-toggle" && (
        <span className="sidebar-icon" aria-hidden dangerouslySetInnerHTML={{ __html: toggleIcon }} />
      )}
    </button>
  );
  // Hidden, only a slim edge handle is left to bring it back.
  if (mode === "hidden")
    return (
      <nav ref={ref} className="sidebar sidebar-hidden" aria-label={t("window.sidebar")}>
        {toggleButton("sidebar-handle")}
        {/* RNF-07: visible even with the sidebar hidden. */}
        <TestMcpBadge />
      </nav>
    );
  const item = ({ id, label }: SidebarItem) => {
    const logo = logoFor(id);
    const count = counts[id] ?? 0;
    return (
      <li key={id}>
        <button
          type="button"
          data-item
          className="sidebar-item"
          aria-current={id === selected ? "page" : undefined}
          title={label}
          onClick={() => onSelect(id)}
        >
          {logo ? (
            // Empty alt: the label beside it already names the button.
            <img className="logo" src={logo} alt="" />
          ) : (
            // Bundled Fluent SVGs, never outside markup.
            <span className="sidebar-icon" aria-hidden dangerouslySetInnerHTML={{ __html: iconFor(id) }} />
          )}
          <span className="sidebar-label">{label}</span>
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
        <img className="sidebar-brand-logo" src={brandLogo} alt="" />
        <span className="sidebar-label sidebar-name">{t("app.name")}</span>
        {toggleButton("sidebar-toggle")}
      </div>
      <ul className="sidebar-list">{top.map(item)}</ul>
      {modules.length > 0 && (
        <>
          <h2 className="sidebar-group">
            <span className="sidebar-label">{t("window.apps")}</span>
          </h2>
          <ul className="sidebar-list">{modules.map(item)}</ul>
        </>
      )}
      <div className="sidebar-foot">
        <TestMcpBadge />
        <ul className="sidebar-list">{foot.map(item)}</ul>
      </div>
    </nav>
  );
}
