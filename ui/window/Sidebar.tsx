import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import "../meetings/dot.css";
import { isRecording, useNow } from "../meetings/live";
import { TestMcpBadge } from "../testing/TestMcpBadge";
import { iconFor } from "./icons";
import { moveFocus } from "./keys";

export interface SidebarItem {
  id: string;
  label: string;
}

interface Props {
  modules: SidebarItem[];
  native: SidebarItem[];
  selected: string;
  onSelect: (id: string) => void;
  ref: Ref<HTMLElement>;
}

export function Sidebar({ modules, native, selected, onSelect, ref }: Props) {
  const { t } = useTranslation();
  const recording = useNow().some(isRecording);
  const item = ({ id, label }: SidebarItem) => (
    <li key={id}>
      <button
        type="button"
        data-item
        className="sidebar-item"
        aria-current={id === selected ? "page" : undefined}
        onClick={() => onSelect(id)}
      >
        {/* Bundled Fluent SVGs, never outside markup. */}
        <span className="sidebar-icon" aria-hidden dangerouslySetInnerHTML={{ __html: iconFor(id) }} />
        {label}
        {id === "meetings" && recording && (
          <span className="meeting-dot sidebar-dot" role="img" aria-label={t("meetings.status.recording")} />
        )}
      </button>
    </li>
  );
  return (
    <nav ref={ref} className="sidebar" aria-label={t("window.sidebar")} aria-keyshortcuts="F6" onKeyDown={moveFocus}>
      <ul className="sidebar-list">{modules.map(item)}</ul>
      <div>
        <TestMcpBadge />
        <ul className="sidebar-list">{native.map(item)}</ul>
      </div>
    </nav>
  );
}
