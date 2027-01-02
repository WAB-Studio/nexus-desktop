// The screens of studyAid that the web opens.
import { lazy } from "react";
import type { Route } from "../studyaid/routes";

export const SCREENS: Route[] = [
  { path: "/", name: "home", View: lazy(() => import("../studyaid/home/HomePage")) },
  { path: "/review", name: "review", View: lazy(() => import("../studyaid/cards/CardsPage")) },
];
