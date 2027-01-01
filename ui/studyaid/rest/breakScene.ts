// What the capybara does in a break: another thing each time.
import { keep, kept } from "../../common/kept";
import type { PhaseOf, SceneName } from "../capybara/scenes";

interface Way {
  /** The phase it waits in until the break ends; without one it plays, and again after a while. */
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
  reeds: { waits: "hide", next: "look" },
  sun: { waits: "bask", next: "look" },
} satisfies Partial<Record<SceneName, Way>>;

/** What was drawn for a break. */
interface Drawn {
  scene: keyof typeof BREAKS;
  /** What it has on when it is `dressed`. */
  wears: "glasses" | "scarf";
  ends: number;
}

export const WAYS: Partial<Record<SceneName, Way>> = { ...BREAKS, orange: LOOKS, look: LOOKS };

const LAST = "studyaid.rest.last";

/** The scene of the break that ends at `ends`: always the same one, and never that of the break before. */
export function breakScene(ends: number): Drawn {
  const last = kept<Drawn>(LAST);
  // The server's clock and this one do not say the same end to the millisecond.
  if (last && Math.abs(last.ends - ends) < 60_000) return last;
  const others = (Object.keys(BREAKS) as Drawn["scene"][]).filter((scene) => scene !== last?.scene);
  const drawn: Drawn = { scene: others[Math.floor(Math.random() * others.length)], wears: Math.random() < 0.5 ? "glasses" : "scarf", ends };
  keep(LAST, drawn);
  return drawn;
}
