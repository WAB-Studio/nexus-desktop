import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import "../meetings/dot.css";
import { isRecording, useNow } from "../meetings/live";
import { TestMcpBadge } from "../testing/TestMcpBadge";
import { iconFor, logoFor, toggleIcon } from "./icons";
import { moveFocus } from "./keys";
import type { SidebarMode } from "./sidebarMode";

export interface SidebarItem {
  id: string;
  label: string;
}

interface Props {
  modules: SidebarItem[];
  native: SidebarItem[];
  selected: string;
  onSelect: (id: string) => void;
  mode: SidebarMode;
  onToggle: () => void;
  ref: Ref<HTMLElement>;
}

export function Sidebar({ modules, native, selected, onSelect, mode, onToggle, ref }: Props) {
  const { t } = useTranslation();
  const recording = useNow().some(isRecording);
  const toggle = t(`window.sidebarToggle.${mode}`);
  // Hidden, only a slim edge handle is left to bring it back.
  if (mode === "hidden")
    return (
      <nav ref={ref} className="sidebar sidebar-hidden" aria-label={t("window.sidebar")}>
        <button
          type="button"
          className="sidebar-handle"
          aria-label={toggle}
          aria-keyshortcuts="Control+B"
          title={toggle}
          onClick={onToggle}
        />
        {/* RNF-07: visible even with the sidebar hidden. */}
        <TestMcpBadge />
      </nav>
    );
  const item = ({ id, label }: SidebarItem) => {
    const logo = logoFor(id);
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
            <img className="sidebar-icon sidebar-logo" src={logo} alt="" />
          ) : (
            // Bundled Fluent SVGs, never outside markup.
            <span className="sidebar-icon" aria-hidden dangerouslySetInnerHTML={{ __html: iconFor(id) }} />
          )}
          <span className="sidebar-label">{label}</span>
          {id === "meetings" && recording && (
            <span className="meeting-dot sidebar-dot" role="img" aria-label={t("meetings.status.recording")} />
          )}
        </button>
      </li>
    );
  };
  return (
    <nav ref={ref} className="sidebar" aria-label={t("window.sidebar")} aria-keyshortcuts="F6" onKeyDown={moveFocus}>
      <div className="sidebar-top">
        <button
          type="button"
          className="sidebar-item sidebar-toggle"
          aria-label={toggle}
          aria-keyshortcuts="Control+B"
          title={toggle}
          onClick={onToggle}
        >
          <span className="sidebar-icon" aria-hidden dangerouslySetInnerHTML={{ __html: toggleIcon }} />
        </button>
        <ul className="sidebar-list">{modules.map(item)}</ul>
      </div>
      <div>
        <TestMcpBadge />
        <ul className="sidebar-list">{native.map(item)}</ul>
      </div>
    </nav>
  );
}
