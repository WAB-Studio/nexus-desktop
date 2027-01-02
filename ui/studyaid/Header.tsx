import roadmapIcon from "@fluentui/svg-icons/icons/map_20_regular.svg?raw";
import communityIcon from "@fluentui/svg-icons/icons/people_20_regular.svg?raw";
import gearIcon from "@fluentui/svg-icons/icons/settings_20_regular.svg?raw";
import exercisesIcon from "@fluentui/svg-icons/icons/task_list_ltr_20_regular.svg?raw";
import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, useMatch } from "react-router";
import logo from "../assets/logos/studyaid.svg";
import { Icon } from "../common/Icon";
import { useLogoState } from "./capybara/useLogoState";
import { ComputerSign } from "./Connection";
import { Avatar } from "./people/Art";
import { useMyCommunity, useUnseenLines } from "./people/useCommunity";

const LivingLogo = lazy(() => import("./capybara/LivingLogo"));

const SECTIONS = [
  { to: "/", icon: exercisesIcon, label: "nav.exercises" },
  { to: "/roadmap", icon: roadmapIcon, label: "nav.roadmap" },
  { to: "/people", icon: communityIcon, label: "nav.community" },
];

export function Header() {
  const { t } = useTranslation("settings");
  const name = t("studyaid.name", { ns: "translation" });
  const mine = useMyCommunity().data;
  const profile = t("title", { ns: "community" });
  const news = t("studyaid.view.community.unseen", { ns: "translation" });
  const reading = !!useMatch("/people");
  const unseen = useUnseenLines() && !reading;
  return (
    <header className="study-header">
      <Link to="/" className="study-brand" aria-label={name}>
        <Suspense fallback={<img className="logo" src={logo} alt="" />}>
          <LivingLogo state={useLogoState()} />
        </Suspense>
        <span>{name}</span>
      </Link>
      <ComputerSign />
      <nav className="study-nav" aria-label={name}>
        {SECTIONS.map(({ to, icon, label }) => (
          <NavLink key={to} to={to} end={to === "/"} className="study-nav-link">
            <Icon svg={icon} />
            {t(label)}
            {unseen && to === "/people" && <span role="img" className="study-dot" aria-label={news} title={news} />}
          </NavLink>
        ))}
        <NavLink to="/settings" className="study-nav-link study-gear" aria-label={t("page.title")} title={t("page.title")}>
          <Icon svg={gearIcon} />
        </NavLink>
        <NavLink to="/me" className="study-me" aria-label={profile} title={profile}>
          <Avatar name={mine?.profile?.name ?? mine?.suggested.name ?? ""} avatar={mine?.profile?.avatar} />
        </NavLink>
      </nav>
    </header>
  );
}
