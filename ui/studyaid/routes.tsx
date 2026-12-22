import { lazy, type ComponentType } from "react";
import { createMemoryRouter, createPath, useRouteError } from "react-router";
import { remember, restored } from "../window/reloadState";
import { queryClient } from "./data/query";
import { Layout, NotFound } from "./Layout";

export interface Screen {
  /** Its name in the journey: never what it shows. */
  name: string;
  /** It draws its own header instead of the module's. */
  ownHeader?: boolean;
}

interface Route extends Screen {
  path: string;
  /** `lazy(() => import("./home/HomePage"))`: each screen loads when it first opens. */
  View: ComponentType;
}

/** Every screen of studyAid. A page keeps what a reload must bring back in its address. */
const ROUTES: Route[] = [
  { path: "/", name: "home", View: lazy(() => import("./home/HomePage")) },
  { path: "/exercises/:id", name: "exercise", ownHeader: true, View: lazy(() => import("./exercise/ExercisePage")) },
  { path: "/roadmap", name: "roadmap", View: lazy(() => import("./roadmap/RoadmapPage")) },
  { path: "/review", name: "review", View: lazy(() => import("./cards/CardsPage")) },
  { path: "/habits", name: "habits", View: lazy(() => import("./habits/HabitsPage")) },
  { path: "/reading", name: "reading", View: lazy(() => import("./reading/ReadingPage")) },
  { path: "/manual/:track/:level", name: "manual", View: lazy(() => import("./manual/ManualPage")) },
  { path: "/settings", name: "settings", View: lazy(() => import("./settings/SettingsPage")) },
  { path: "*", name: "not-found", View: NotFound },
];

// A layout that throws is the window's to show (ViewBoundary), not the router's.
function Rethrow(): never {
  throw useRouteError();
}

/** The last place, for a reload (F5); another sidebar entry leaves the router as it is. */
const PLACE = "studyaid.place";

/** Nexus's window has one address: studyAid's live here, in memory. */
export const router = createMemoryRouter(
  [
    {
      element: <Layout />,
      errorElement: <Rethrow />,
      children: ROUTES.map(({ path, View, ...screen }) => ({ path, handle: screen, element: <View /> })),
    },
  ],
  { initialEntries: [restored(PLACE) ?? "/"] },
);
router.subscribe(({ location }) => remember(PLACE, createPath(location)));

/** Another person signs in, or the test MCP changes whose data this is: nothing read before shows again. */
export function startOver() {
  void router.navigate("/", { replace: true });
  void queryClient.resetQueries();
}
