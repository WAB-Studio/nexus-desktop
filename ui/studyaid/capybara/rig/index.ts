// What every scene is made of, in one chunk that loads with the first of them.
import { clock, widen, type Lit, type Parts } from "./animal";

export * as Capy from "./animal";
export { DRAWING } from "./drawing";
export * as K from "./helpers";

/** Draws the scene at `t`, `touch` seconds into its `touches` (-1, none). */
interface Drawing {
  (t: number, touch: number): void;
  /** For a scene that looks where it is told: a direction, each from -1 to 1. */
  look?: (x: number, y: number) => void;
}

export interface Scene {
  /** In seconds. At 0 it is the still drawing, and at its end unless `still` says otherwise. */
  duration: number;
  /** Where it stays once it has played, when it is not at its end. */
  still?: number;
  /** From when to when each goes. One that is waited in begins and ends the same. */
  phases?: Record<string, number[]>;
  /** What it does when it is touched, one each time, on a time of its own over the scene's. */
  touches?: Record<string, number[]>;
  /** It begins by day also in the dark theme. */
  day?: boolean;
  /** The same with so many things in it, or drawn from something. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  of?: (from: any) => Scene;
  /** When it is not that of the whole animal. */
  viewBox?: string;
  /** Every id starts with `uid` and a hyphen. */
  markup: (uid: string, night: Lit) => string;
  /** `$` gives an element by its id without the `uid`. */
  rig: ($: Parts, night: Lit) => Drawing;
}

/** The light of the hour, which goes around a scene that is drawn by day. */
export type Daylight = typeof import("../scenes/day");

/** Draws a scene in `svg`, and answers how to put it at a moment; `now` is the night's own time. With a `frame`, the viewBox
 * it fills, or one of the scene's own, it goes to the edges, and who holds it makes the corners. */
export function stage(svg: SVGSVGElement, { markup, rig, day, viewBox }: Scene, uid: string, night: boolean, daylight?: Daylight, frame?: string) {
  const light = night && !day ? undefined : daylight;
  const lit = night || (frame && !light ? "day" : false);
  const scene = lit && frame ? widen(markup(uid, lit), uid, frame, lit) : markup(uid, lit);
  svg.innerHTML = light ? light.markup(uid, scene, svg.getAttribute("viewBox")!, frame || viewBox ? 0 : 96) : scene;
  const parts = new Map([...svg.querySelectorAll("[id]")].map((part) => [part.id.slice(uid.length + 1), part]));
  const $ = (name: string) => parts.get(name)!;
  const draw = rig($, lit);
  const seek = (t: number, now: number, touch = -1) => {
    clock.now = now;
    draw(t, touch);
    light?.paint($, now);
  };
  return { seek, look: draw.look };
}
