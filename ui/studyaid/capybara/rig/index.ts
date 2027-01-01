// What every scene is made of, in one chunk that loads with the first of them.
import { clock, type Parts } from "./animal";

export * as Capy from "./animal";
export { DRAWING } from "./drawing";
export * as K from "./helpers";

export interface Scene {
  /** In seconds. At 0 and at its end it is the still drawing. */
  duration: number;
  /** From when to when each goes. One that is waited in begins and ends the same. */
  phases?: Record<string, number[]>;
  /** Every id starts with `uid` and a hyphen. */
  markup: (uid: string, night: boolean) => string;
  /** `$` gives an element by its id without the `uid`; the answer draws the scene at a moment. */
  rig: ($: Parts, night: boolean) => (t: number) => void;
}

/** Draws a scene in `svg`. The answer puts it at `t`, with the night's own time at `now`. */
export function stage(svg: SVGSVGElement, { markup, rig }: Scene, uid: string, night: boolean) {
  svg.innerHTML = markup(uid, night);
  const parts = new Map([...svg.querySelectorAll("[id]")].map((part) => [part.id.slice(uid.length + 1), part]));
  const pose = rig((name) => parts.get(name)!, night);
  return (t: number, now: number) => {
    clock.now = now;
    pose(t);
  };
}
