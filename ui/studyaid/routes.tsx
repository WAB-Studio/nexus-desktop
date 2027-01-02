// studyAid's addresses. They live in memory: Nexus's window has one address, and on an iPhone changing the page's asks for
// the microphone again.
import type { ComponentType } from "react";
import { createMemoryRouter, createPath, useRouteError, type NavigateOptions } from "react-router";
import { remember, restored } from "../window/reloadState";
import { forgetActivity } from "./activityLog";
import { queryClient } from "./data/query";
import { Layout, NotFound } from "./Layout";

export interface Screen {
  /** Its name in the journey: never what it shows. */
  name: string;
  /** It draws its own header instead of the module's. */
  ownHeader?: boolean;
  /** One thing to do and a way out: on a phone, nothing of the module is around it. */
  alone?: boolean;
}

export interface Route extends Screen {
  path: string;
  /** `lazy(() => import("./home/HomePage"))`: each screen loads when it first opens. */
  View: ComponentType;
}

// A layout that throws is the window's to show (ViewBoundary), not the router's.
function Rethrow(): never {
  throw useRouteError();
}

/** `place`: where the last address is kept for a reload, as another sidebar entry leaves the router as it is. */
export function studyRouter(routes: Route[], place: string) {
  const router = createMemoryRouter(
    [
      {
        element: <Layout />,
        errorElement: <Rethrow />,
        children: [...routes, { path: "*", name: "not-found", View: NotFound }].map(({ path, View, ...screen }) => ({ path, handle: screen, element: <View /> })),
      },
    ],
    { initialEntries: [restored(place) ?? "/"] },
  );
  router.subscribe(({ location }) => remember(place, createPath(location)));
  return router;
}
export type StudyRouter = ReturnType<typeof studyRouter>;

/** Another person signs in, or the test MCP changes whose data this is: nothing read before shows again. */
export function startOver(navigate: (to: string, options: NavigateOptions) => void | Promise<void>) {
  forgetActivity();
  void navigate("/", { replace: true });
  void queryClient.resetQueries();
}
