// The capybara's scenes, each loaded only when it shows. To add one, from a piece drawn apart (`PIECES["x"] = …`, a
// plain function of time over the globals `Capy`, `K` and `DRAWING`):
// 1. Copy it to `scenes/<name>.js`, with `import { Capy, K } from "../rig";` above and `export default` for
//    `PIECES["x"] =`. `Capy.draw($, pose, night)` takes no time: the night has its own. `looks` and
//    `input` go; what a click starts are its `touches`, and where it stays, if not at its end, `still`, and the same
//    scene with `n` things in it, or drawn from something, `of(…)`.
// 2. Add its line here.
// 3. `<Capybara scene="<name>" label={t("…")} />` where it goes, its text in every language.
// They stay plain JavaScript (tsconfig's `allowJs`): a drawing's numbers, with the colours of its own things in it.
import type { Scene } from "./rig";

export const SCENES = {
  bird: () => import("./scenes/bird"),
  book: () => import("./scenes/book"),
  box: () => import("./scenes/box"),
  bye: () => import("./scenes/bye"),
  calm: () => import("./scenes/calm"),
  courier: () => import("./scenes/courier"),
  dive: () => import("./scenes/dive"),
  drain: () => import("./scenes/drain"),
  dressed: () => import("./scenes/dressed"),
  dusk: () => import("./scenes/dusk"),
  ears: () => import("./scenes/ears"),
  family: () => import("./scenes/family"),
  fishing: () => import("./scenes/fishing"),
  headband: () => import("./scenes/headband"),
  headphones: () => import("./scenes/headphones"),
  heads: () => import("./scenes/heads"),
  leap: () => import("./scenes/leap"),
  leaves: () => import("./scenes/leaves"),
  log: () => import("./scenes/log"),
  look: () => import("./scenes/look"),
  map: () => import("./scenes/map"),
  nap: () => import("./scenes/nap"),
  orange: () => import("./scenes/orange"),
  paddles: () => import("./scenes/paddles"),
  paints: () => import("./scenes/paints"),
  paw: () => import("./scenes/paw"),
  pond: () => import("./scenes/pond"),
  postcard: () => import("./scenes/postcard"),
  raft: () => import("./scenes/raft"),
  reeds: () => import("./scenes/reeds"),
  stones: () => import("./scenes/stones"),
  sun: () => import("./scenes/sun"),
  swim: () => import("./scenes/swim"),
  together: () => import("./scenes/together"),
  week: () => import("./scenes/week"),
  writes: () => import("./scenes/writes"),
  year: () => import("./scenes/year"),
} satisfies Record<string, () => Promise<{ default: Scene }>>;

/** To fill a banner with one: the whole animal in its middle. */
export const WIDE = "-1110 130 3275 655";

export type SceneName = keyof typeof SCENES;
type Loaded<S extends SceneName> = Awaited<ReturnType<(typeof SCENES)[S]>>["default"];
/** The phases of a scene, or of any of several. */
export type PhaseOf<S extends SceneName> = S extends SceneName ? (Loaded<S> extends { phases: infer P } ? keyof P & string : never) : never;
/** What a scene is drawn from, if it is from anything but a number. */
export type Of<S extends SceneName> = S extends SceneName ? (Loaded<S> extends { of: (from: infer O) => unknown } ? O : never) : never;
