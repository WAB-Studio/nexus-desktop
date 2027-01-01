// What fills each place of the exercise's screen. A part has its line here, `lazy(() => import("./tutor/Panel"))`, and
// loads when it is first needed.
import { lazy } from "react";
import type { Tab } from "studyaid-client/views";
import type { Places, TabContent } from "./contracts";
import { ReviewBadge } from "./review/ReviewBadge";

/** By the names the server gives them. */
export const TAB_CONTENT: Record<Tab, TabContent> = {
  "start-here": { Content: lazy(() => import("./start/StartHere")) },
  work: { Content: lazy(() => import("./work/WorkTab")), problem: true },
  canvas: { Content: lazy(() => import("./canvas/CanvasTab")), problem: true, always: true },
  pr: { Content: lazy(() => import("./review/PrTab")), Badge: ReviewBadge, problem: true },
  screen: { Content: lazy(() => import("./review/ScreenTab")), Badge: ReviewBadge, problem: true },
  speak: { Content: lazy(() => import("./speak/SpeakTab")), problem: true },
  editor: { Content: lazy(() => import("./editor/EditorTab")), problem: true, always: true },
  solution: { Content: lazy(() => import("./start/Solution").then(({ Solution }) => ({ default: Solution }))) },
  rubric: { Content: lazy(() => import("./start/Solution").then(({ Rubric }) => ({ default: Rubric }))) },
  reference: { Content: lazy(() => import("./review/Reference")) },
};

export const PLACES: Places = {
  Rest: lazy(() => import("../rest/Rest")),
  Tutor: lazy(() => import("./tutor/Panel")),
  Lesson: lazy(() => import("./lesson/Lesson")),
  LessonAgain: lazy(() => import("./lesson/LessonAgain")),
  Files: lazy(() => import("./editor/Files")),
  Tests: lazy(() => import("./tests/TestsPanel")),
  Calculator: lazy(() => import("./calculator/Calculator")),
  Conversation: lazy(() => import("./conversation/Conversation")),
  Word: lazy(() => import("./word/Word")),
  Manual: lazy(() => import("../manual/Manual")),
};
