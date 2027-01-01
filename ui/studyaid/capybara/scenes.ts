// The capybara's scenes, each loaded only when it shows. To add one, from a piece drawn apart (`PIECES["x"] = …`, a
// plain function of time over the globals `Capy`, `K` and `DRAWING`):
// 1. Copy it to `scenes/<name>.js`, with `import { Capy, K } from "../rig";` above and `export default` for
//    `PIECES["x"] =`. `Capy.draw($, pose, night)` takes no time: the night has its own. `looks` and
//    `input` go; what a click starts are its `touches`, and where it stays, if not at its end, `still`.
// 2. Add its line here.
// 3. `<Capybara scene="<name>" label={t("…")} />` where it goes, its text in every language.
// They stay plain JavaScript (tsconfig's `allowJs`): a drawing's numbers, with the colours of its own things in it.
import type { Scene } from "./rig";

export const SCENES = {
  bird: () => import("./scenes/bird"),
  calm: () => import("./scenes/calm"),
  dive: () => import("./scenes/dive"),
  dusk: () => import("./scenes/dusk"),
  look: () => import("./scenes/look"),
  nap: () => import("./scenes/nap"),
  orange: () => import("./scenes/orange"),
} satisfies Record<string, () => Promise<{ default: Scene }>>;

export type SceneName = keyof typeof SCENES;
type Loaded<S extends SceneName> = Awaited<ReturnType<(typeof SCENES)[S]>>["default"];
/** The phases of a scene, or of any of several. */
export type PhaseOf<S extends SceneName> = S extends SceneName ? (Loaded<S> extends { phases: infer P } ? keyof P & string : never) : never;
