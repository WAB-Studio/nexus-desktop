// The screens of studyAid that the web opens.
import { lazy } from "react";
import type { Route } from "../studyaid/routes";

export const SCREENS: Route[] = [
  { path: "/", name: "home", View: lazy(() => import("../studyaid/home/HomePage")) },
  { path: "/exercises/:id", name: "exercise", ownHeader: true, View: lazy(() => import("../studyaid/exercise/ExercisePage")) },
  { path: "/manual/:track/:level", name: "manual", View: lazy(() => import("../studyaid/manual/ManualPage")) },
  { path: "/review", name: "review", alone: true, View: lazy(() => import("../studyaid/cards/CardsPage")) },
];
