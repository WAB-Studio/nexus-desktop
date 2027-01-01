import { useEffect, useId, useRef, useState } from "react";
import { useMedia } from "../../common/useMedia";
import { useLatest } from "../lib/useLatest";
import "./capybara.css";
import type { Scene, stage } from "./rig";
import { SCENES, type SceneName } from "./scenes";
import { claimTurn } from "./turn";

interface Props {
  scene: SceneName;
  /** What it shows, in words. Without them it is only decoration. */
  label?: string;
  /** The phase it waits in, over and over, until there is none. Without it the scene plays once. */
  phase?: string;
  /** It played to its end, where it stays still. */
  onEnd?: () => void;
  /** Who moves when two are on screen: the highest. */
  priority?: number;
  /** What it shows while another one moves. */
  waiting?: "still" | "nothing";
}

interface Loaded {
  name: SceneName;
  scene: Scene;
  stage: typeof stage;
}

/** studyAid's capybara. It only draws while it is on screen and its scene goes on; with reduced motion it is still, as
 * its phase begins or, if it plays once, ended. */
export function Capybara({ scene, label, phase, onEnd, priority = 0, waiting = "still" }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const uid = useId();
  const night = useMedia("(prefers-color-scheme: dark)");
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const ended = useLatest(onEnd);
  /** The last scene stays drawn until the next one is here. */
  const [loaded, setLoaded] = useState<Loaded>();
  const [shown, setShown] = useState(false);
  /** Where the scene is, and the night's own time: hidden or in the other theme, it goes on from there. */
  const place = useRef<{ of?: Loaded; t: number; now: number }>({ t: 0, now: 0 });

  useEffect(() => {
    if (loaded?.name === scene) return;
    let current = true;
    void Promise.all([SCENES[scene](), import("./rig")]).then(
      ([{ default: drawn }, { stage }]) => current && setLoaded({ name: scene, scene: drawn, stage }),
    );
    return () => {
      current = false;
    };
  }, [scene, loaded]);

  const waitsIn = useLatest(phase);
  // Still, there is no frame to hear in that it was told to go on.
  const stillPhase = still ? phase : undefined;
  useEffect(() => {
    if (loaded?.name !== scene) return;
    const { duration, phases } = loaded.scene;
    const wait = () => (waitsIn.current ? phases?.[waitsIn.current] : undefined);
    const here = place.current;
    if (here.of !== loaded) Object.assign(here, { of: loaded, t: 0 });
    const seek = loaded.stage(svg.current!, loaded.scene, uid, night);
    const put = (t: number) => {
      here.t = t;
      seek(t, here.now);
    };
    const end = () => {
      put(duration);
      ended.current?.();
    };
    if (here.t === duration) return put(duration);
    put((still && wait()?.[0]) || here.t);
    if (still) {
      setShown(true);
      return wait() ? undefined : end();
    }

    let frame = 0;
    let before = 0;
    let release: (() => void) | undefined;
    const step = (time: number) => {
      // A slow frame is no jump.
      const passed = before ? Math.min(0.1, (time - before) / 1000) : 0;
      before = time;
      here.now += passed;
      const [from, to] = wait() ?? [0, 0];
      let t = here.t + passed;
      if (here.t < to && t >= to) t -= to - from;
      if (t < duration || to) {
        put(t % duration);
        frame = requestAnimationFrame(step);
      } else {
        stop();
        end();
      }
    };
    const leave = () => {
      cancelAnimationFrame(frame);
      before = 0;
      release?.();
      release = undefined;
    };
    const stop = () => {
      eye.disconnect();
      leave();
    };
    const onTurn = (mine: boolean) => {
      const moved = before > 0;
      setShown(mine);
      cancelAnimationFrame(frame);
      before = 0;
      if (mine) frame = requestAnimationFrame(step);
      else if (wait() || !moved) put(0);
      else {
        // Cut halfway, it has played.
        stop();
        end();
      }
    };
    const eye = new IntersectionObserver((entries) => {
      if (!entries.at(-1)!.isIntersecting) return leave();
      release ??= claimTurn(priority, onTurn);
      if (here.t === duration) leave();
    });
    eye.observe(svg.current!);
    return stop;
  }, [loaded, scene, stillPhase, night, still, uid, priority, ended, waitsIn]);

  return (
    <svg
      ref={svg}
      viewBox="128 130 800 655"
      className="capybara"
      data-hidden={(waiting === "nothing" && !shown) || undefined}
      role={label && "img"}
      aria-label={label}
      aria-hidden={!label}
    />
  );
}
