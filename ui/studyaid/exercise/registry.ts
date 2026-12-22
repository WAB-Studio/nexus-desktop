// What fills each place of the exercise's screen. A part has its line here, `lazy(() => import("./tutor/Panel"))`, and
// loads when it is first needed; until it has one, its place shows empty.
import type { Tab } from "studyaid-client/views";
import type { Places, TabContent } from "./contracts";

const Empty = () => null;

/** By the names the server gives them, but the conversation's: it is always in its card. */
export const TAB_CONTENT: Record<Exclude<Tab, "speak">, TabContent> = {
  "start-here": { Content: Empty },
  work: { Content: Empty, problem: true },
  canvas: { Content: Empty, problem: true, always: true },
  pr: { Content: Empty, problem: true },
  screen: { Content: Empty, problem: true },
  editor: { Content: Empty, problem: true, always: true },
  solution: { Content: Empty },
  rubric: { Content: Empty },
  reference: { Content: Empty },
};

export const PLACES: Places = {
  Rest: ({ children }) => children,
  Tutor: Empty,
  Lesson: Empty,
  LessonAgain: Empty,
  Files: Empty,
  Tests: Empty,
  Calculator: Empty,
  Conversation: Empty,
  Word: Empty,
  Manual: Empty,
};
