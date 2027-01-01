// What the capybara does in a break: another thing each time.
import { keep, kept } from "../../common/kept";
import type { PhaseOf, SceneName } from "../capybara/scenes";

interface Way {
  /** The phase it waits in until the break ends; without one it plays once. */
  waits?: PhaseOf<SceneName>;
  /** What comes once it has ended. What it brought would vanish: then it is the same one, which stays as it is. */
  next: SceneName;
}
const LOOKS = { next: "look" } as const;
const BREAKS = {
  bird: { waits: "doze", next: "orange" },
  book: LOOKS,
  dressed: { waits: "float", next: "dressed" },
  family: LOOKS,
  headband: { waits: "worn", next: "headband" },
  headphones: { waits: "worn", next: "headphones" },
  leap: LOOKS,
  leaves: { waits: "asleep", next: "look" },
  log: { waits: "rest", next: "log" },
  paddles: { waits: "swim", next: "look" },
  paw: LOOKS,
  raft: { waits: "float", next: "raft" },
  reeds: LOOKS,
  stones: { waits: "rest", next: "stones" },
  sun: { waits: "bask", next: "look" },
} satisfies Partial<Record<SceneName, Way>>;
type Break = keyof typeof BREAKS;

export const WAYS: Partial<Record<SceneName, Way>> = { ...BREAKS, orange: LOOKS, look: { waits: "about", next: "look" } };

const LAST = "studyaid.rest.last";

/** The scene of the break that ends at `ends`: the same one while it lasts, and never that of the break before. */
export function breakScene(ends: number): Break {
  const last = kept<{ scene: Break; ends: number }>(LAST);
  if (last && Date.now() < last.ends) return last.scene;
  const others = (Object.keys(BREAKS) as Break[]).filter((scene) => scene !== last?.scene);
  const scene = others[Math.floor(Math.random() * others.length)];
  keep(LAST, { scene, ends });
  return scene;
}
