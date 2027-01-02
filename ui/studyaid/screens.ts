// Every screen of studyAid, the same in Nexus and on the web. A page keeps what a reload must bring back in its address.
import { lazy } from "react";
import type { Route } from "./routes";

export const SCREENS: Route[] = [
  { path: "/", name: "home", View: lazy(() => import("./home/HomePage")) },
  { path: "/exercises/:id", name: "exercise", ownHeader: true, View: lazy(() => import("./exercise/ExercisePage")) },
  { path: "/roadmap", name: "roadmap", View: lazy(() => import("./roadmap/RoadmapPage")) },
  { path: "/review", name: "review", alone: true, View: lazy(() => import("./cards/CardsPage")) },
  { path: "/manual/:track/:level", name: "manual", View: lazy(() => import("./manual/ManualPage")) },
  { path: "/paths/:id", name: "path", View: lazy(() => import("./paths/PathPage")) },
  { path: "/settings", name: "settings", View: lazy(() => import("./settings/SettingsPage")) },
  { path: "/me", name: "me", View: lazy(() => import("./people/MePage")) },
  { path: "/people", name: "people", View: lazy(() => import("./people/CommunityPage")) },
  { path: "/people/:handle", name: "person", View: lazy(() => import("./people/PersonPage")) },
  { path: "/year", name: "year", View: lazy(() => import("./year/YearPage")) },
];
