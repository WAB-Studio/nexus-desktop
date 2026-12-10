import { useTranslation } from "react-i18next";
import { TestMcpBadge } from "../testing/TestMcpBadge";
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
}

export function Sidebar({ modules, native, selected, onSelect }: Props) {
  const { t } = useTranslation();
  const item = ({ id, label }: SidebarItem) => (
    <li key={id}>
      <button
        type="button"
        data-item
        className="sidebar-item"
        aria-current={id === selected ? "page" : undefined}
        onClick={() => onSelect(id)}
      >
        <span className="sidebar-icon" aria-hidden>
          {label.charAt(0)}
        </span>
        {label}
      </button>
    </li>
  );
  return (
    <nav className="sidebar" aria-label={t("window.sidebar")} onKeyDown={moveFocus}>
      <ul className="sidebar-list">{modules.map(item)}</ul>
      <div>
        <TestMcpBadge />
        <ul className="sidebar-list">{native.map(item)}</ul>
      </div>
    </nav>
  );
}
