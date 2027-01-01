// The capybara's scenes, each loaded only when it shows. To add one, from a piece drawn apart (`PIECES["x"] = …`, a
// plain function of time over the globals `Capy`, `K` and `DRAWING`):
// 1. Copy it to `scenes/<name>.js`, with `import { Capy, K } from "../rig";` above and `export default` for
//    `PIECES["x"] =`. `Capy.draw($, pose, night)` takes no time: the night has its own. `looks` and
//    `input` go; what a click starts are its `touches`, and where it stays, if not at its end, `still`, and the same scene with `n` things in it, `of(n)`.
// 2. Add its line here.
// 3. `<Capybara scene="<name>" label={t("…")} />` where it goes, its text in every language.
// They stay plain JavaScript (tsconfig's `allowJs`): a drawing's numbers, with the colours of its own things in it.
import type { Scene } from "./rig";

export const SCENES = {
  bird: () => import("./scenes/bird"),
  book: () => import("./scenes/book"),
  bye: () => import("./scenes/bye"),
  calm: () => import("./scenes/calm"),
  dive: () => import("./scenes/dive"),
  drain: () => import("./scenes/drain"),
  dusk: () => import("./scenes/dusk"),
  fishing: () => import("./scenes/fishing"),
  headphones: () => import("./scenes/headphones"),
  look: () => import("./scenes/look"),
  map: () => import("./scenes/map"),
  nap: () => import("./scenes/nap"),
  orange: () => import("./scenes/orange"),
  paddles: () => import("./scenes/paddles"),
  paints: () => import("./scenes/paints"),
  paw: () => import("./scenes/paw"),
  reeds: () => import("./scenes/reeds"),
  stones: () => import("./scenes/stones"),
  writes: () => import("./scenes/writes"),
} satisfies Record<string, () => Promise<{ default: Scene }>>;

export type SceneName = keyof typeof SCENES;
type Loaded<S extends SceneName> = Awaited<ReturnType<(typeof SCENES)[S]>>["default"];
/** The phases of a scene, or of any of several. */
export type PhaseOf<S extends SceneName> = S extends SceneName ? (Loaded<S> extends { phases: infer P } ? keyof P & string : never) : never;
