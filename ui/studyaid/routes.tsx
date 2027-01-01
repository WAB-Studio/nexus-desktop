import { lazy, type ComponentType } from "react";
import { createMemoryRouter, createPath, useRouteError } from "react-router";
import { forgetActivity } from "./activityLog";
import { onStudyAidPlace, STUDYAID_PLACE } from "../window/navigate";
import { remember, restored } from "../window/reloadState";
import { queryClient } from "./data/query";
import { farewell } from "./Join";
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
  { path: "/manual/:track/:level", name: "manual", View: lazy(() => import("./manual/ManualPage")) },
  { path: "/paths/:id", name: "path", View: lazy(() => import("./paths/PathPage")) },
  { path: "/settings", name: "settings", View: lazy(() => import("./settings/SettingsPage")) },
  { path: "/me", name: "me", View: lazy(() => import("./people/MePage")) },
  { path: "/people", name: "people", View: lazy(() => import("./people/CommunityPage")) },
  { path: "/people/:handle", name: "person", View: lazy(() => import("./people/PersonPage")) },
  { path: "/year", name: "year", View: lazy(() => import("./year/YearPage")) },
  { path: "*", name: "not-found", View: NotFound },
];

// A layout that throws is the window's to show (ViewBoundary), not the router's.
function Rethrow(): never {
  throw useRouteError();
}

/** Nexus's window has one address: studyAid's live here, in memory; the last one is for a reload (F5), as another sidebar
 * entry leaves the router as it is. */
export const router = createMemoryRouter(
  [
    {
      element: <Layout />,
      errorElement: <Rethrow />,
      children: ROUTES.map(({ path, View, ...screen }) => ({ path, handle: screen, element: <View /> })),
    },
  ],
  { initialEntries: [restored(STUDYAID_PLACE) ?? "/"] },
);
router.subscribe(({ location }) => remember(STUDYAID_PLACE, createPath(location)));
onStudyAidPlace((address) => void router.navigate(address));

/** Another person signs in, or the test MCP changes whose data this is: nothing read before shows again. */
export function startOver() {
  farewell.due = false;
  forgetActivity();
  void router.navigate("/", { replace: true });
  void queryClient.resetQueries();
}
