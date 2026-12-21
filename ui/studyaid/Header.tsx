import habitsIcon from "@fluentui/svg-icons/icons/calendar_checkmark_20_regular.svg?raw";
import roadmapIcon from "@fluentui/svg-icons/icons/map_20_regular.svg?raw";
import gearIcon from "@fluentui/svg-icons/icons/settings_20_regular.svg?raw";
import exercisesIcon from "@fluentui/svg-icons/icons/task_list_ltr_20_regular.svg?raw";
import { useTranslation } from "react-i18next";
import { Link, NavLink } from "react-router";
import logo from "../assets/logos/studyaid.svg";
import { Icon } from "../common/Icon";

const SECTIONS = [
  { to: "/", icon: exercisesIcon, label: "nav.exercises" },
  { to: "/roadmap", icon: roadmapIcon, label: "nav.roadmap" },
  { to: "/habits", icon: habitsIcon, label: "nav.habits" },
];

export function Header() {
  const { t } = useTranslation("settings");
  const name = t("studyaid.name", { ns: "translation" });
  return (
    <header className="study-header">
      <Link to="/" className="study-brand">
        <img className="logo" src={logo} alt="" />
        {name}
      </Link>
      <nav className="study-nav" aria-label={name}>
        {SECTIONS.map(({ to, icon, label }) => (
          <NavLink key={to} to={to} end className="study-nav-link">
            <Icon svg={icon} />
            {t(label)}
          </NavLink>
        ))}
        <NavLink to="/settings" className="study-nav-link study-gear" aria-label={t("page.title")} title={t("page.title")}>
          <Icon svg={gearIcon} />
        </NavLink>
      </nav>
    </header>
  );
}
