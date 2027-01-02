// What the exercise's screen gives its parts (a tab, the tutor's panel, a card) and what they give back. A part takes it
// with `useExercise` and `useTutor`, its files with `useFile` or `useJsonFile` (files.ts), and has its line in
// registry.ts. None knows the others, nor the exercise's kind: the server says what the screen has.
import { createContext, use, type ComponentType, type ReactNode } from "react";
import type { Exercise, ExerciseDetail, FileContent, ImageInput } from "studyaid-client/api";
import type { LessonView } from "studyaid-client/learn";
import type { CenterTabs, OpenFile, TabKey } from "../lib/centerTabs";
import type { Quote } from "../lib/tutorQuotes";

export interface ExerciseScreen {
  detail: ExerciseDetail;
  /** The exercise is closed: everything in it is only to read. */
  closed: boolean;
  /** It takes no answer and no press, now: it is closed, or no computer of the student's can work. Only what is closed is
   * drawn as closed. */
  frozen: boolean;
  center: Center;
  /** Everything the student wrote is on the server. Before whatever reads it there (a test run); it rejects, with what to
   * show the student, when it is not. */
  flush: () => Promise<void>;
  /** The same before a turn with an agent, with what goes in the turn's arguments besides its text. */
  prepareTurn: () => Promise<TurnExtras>;
  /** Gives the turns the image of a view that only the page can draw; it returns how to take it back. An effect's. */
  addImage: (draw: DrawImage) => () => void;
}

export interface TurnExtras {
  /** The drawing or the screen under review, as the student has it now. */
  canvas?: ImageInput;
}
/** Nothing when there is nothing drawn, or it is too large to send, which its tab says. */
export type DrawImage = () => Promise<ImageInput | undefined>;

/** The centre's tabs: the view's, where the editor is one tab per open file. */
export interface Center {
  /** The files open, in order, and the tab on screen. */
  tabs: CenterTabs;
  /** Brings a tab of the view (`work`) or an open file (`fileKey`) to the front. */
  show: (tab: TabKey) => void;
  /** Goes where the student works: its tab or, with an editor, a file. */
  work: () => void;
  /** Opens a file at the end, or shows its tab. */
  open: (file: OpenFile) => void;
  close: (tab: TabKey) => void;
  /** `tab` goes to where `to` is. */
  move: (tab: TabKey, to: TabKey) => void;
  /** Once the student asked for it: its tabs appear then. */
  solution: FileContent[] | null;
}

/** The tutor's panel, whoever asks for it. Apart from the screen's: it changes with every letter the student writes. */
export interface Tutor {
  open: boolean;
  show: () => void;
  close: () => void;
  /** What the student is writing and has not sent. It is kept with the panel closed, a reload, or Nexus's window closed. */
  message: TutorMessage;
  setMessage: (change: (message: TutorMessage) => TutorMessage) => void;
  /** Quotes something in the message, with the panel open and the focus in its box. */
  ask: (quote: Quote) => void;
  /** The `ref` of the message's box. */
  box: (box: HTMLTextAreaElement | null) => void;
  /** The close is being written: the tutor takes no message until it is. */
  closing: boolean;
}

export interface TutorMessage {
  text: string;
  quotes: Quote[];
}
export const NO_MESSAGE: TutorMessage = { text: "", quotes: [] };

/** A tab of the centre. Its box is as tall as the centre and scrolls. */
export interface TabContent {
  Content: ComponentType<TabProps>;
  /** Beside its name: a count. */
  Badge?: ComponentType;
  /** Mounted with the screen instead of when it is first shown; every tab stays mounted from then on. */
  always?: true;
  /** The student works in it: the exercise's context and problem show beside it. */
  problem?: true;
}

export interface TabProps {
  /** It is the tab on screen. */
  active: boolean;
}

/** The places of the screen that are not a tab. Each fills its box, which scrolls. */
export interface Places {
  /** Holds a pending exercise behind a break; its children are the screen. */
  Rest: ComponentType<{ exercise: Exercise; children: ReactNode }>;
  /** Beside the centre. */
  Tutor: ComponentType;
  /** Instead of the centre, until the problem starts. */
  Lesson: ComponentType<{ lesson: LessonView }>;
  /** Instead of Start here, while the student rereads it. */
  LessonAgain: ComponentType<{ lesson: LessonView; onBack: () => void }>;
  /** With an editor: at the left of the centre, and under it. */
  Files: ComponentType;
  Tests: ComponentType;
  /** In floating cards. Minimizing a card unmounts what it has. */
  Calculator: ComponentType;
  Conversation: ComponentType;
  Word: ComponentType<{ word: Word }>;
  /** `at`: the topic, or the block in it, that a link names; `opening`, that link, new each time it is followed. */
  Manual: ComponentType<{ track: string; level: number; at?: string; opening: object }>;
}

/** A word or a short phrase to look up, with the sentence it was read in. */
export interface Word {
  text: string;
  context?: string;
}

export const ExerciseContext = createContext<ExerciseScreen | null>(null);
export const TutorContext = createContext<Tutor | null>(null);

function given<T>(value: T | null): T {
  if (!value) throw new Error("only inside an exercise's screen");
  return value;
}
export const useExercise = () => given(use(ExerciseContext));
export const useTutor = () => given(use(TutorContext));
