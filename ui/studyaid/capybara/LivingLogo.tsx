import { useEffect, useId, useRef, useState } from "react";
import { useMedia } from "../../common/useMedia";
import { stage } from "./rig";
import scene from "./scenes/logo";
import { claimTurn } from "./turn";

/** `calm` blinks now and then; `working` lets bubbles go; `ready` opens its eye. */
export type LogoState = "calm" | "working" | "ready" | "asleep" | "still";

const FRAME_MS = 40;
/** From one state to another, and how long a blink takes, in seconds. */
const SETTLES = 3;
const BLINK = 0.5;
/** When it blinks, in its own time: see the scene. */
const nextBlink = (t: number) => t + ((((3 - t) % 7) + 7) % 7 || 7);

/** studyAid's logo, redrawn for its size. On every screen: between one blink and the next it asks for no frame, and it is
 * still while anything else moves. */
export default function LivingLogo({ state }: { state: LogoState }) {
  const svg = useRef<SVGSVGElement>(null);
  const uid = useId();
  const night = useMedia("(prefers-color-scheme: dark)");
  const motionless = useMedia("(prefers-reduced-motion: reduce)");
  const [mine, setMine] = useState(false);
  const clock = useRef(0);
  const quiet = motionless || state === "still";
  useEffect(() => (quiet ? undefined : claimTurn(-2, setMine)), [quiet]);
  const now = quiet || !mine ? "still" : state;

  const pose = useRef<ReturnType<typeof scene.rig>>(undefined);
  useEffect(() => {
    // `stage` draws one that tells its state too.
    stage(svg.current!, { ...scene, rig: ($, night) => (pose.current = scene.rig($, night)) }, uid, night);
    pose.current!.state("still");
    pose.current!(clock.current);
  }, [uid, night]);

  useEffect(() => {
    const draw = (t: number) => pose.current!((clock.current = t));
    pose.current!.state(now);
    if (now === "still") return draw(clock.current + SETTLES);
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let before = performance.now();
    let until = clock.current + SETTLES;
    const step = (time: number) => {
      const passed = time - before;
      if (passed >= FRAME_MS) {
        before = time;
        draw(clock.current + Math.min(passed, 4 * FRAME_MS) / 1000);
      }
      if (now === "working" || clock.current < until) frame = requestAnimationFrame(step);
      else if (now !== "asleep") {
        const blink = nextBlink(clock.current) - 0.1;
        timer = setTimeout(() => {
          clock.current = Math.max(clock.current, blink);
          until = blink + BLINK + 0.1;
          before = performance.now();
          frame = requestAnimationFrame(step);
        }, (blink - clock.current) * 1000);
      }
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [now, night]);

  return <svg ref={svg} viewBox={scene.viewBox} className="logo" aria-hidden />;
}
