import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { useMedia } from "../../common/useMedia";
import { useStatus } from "../data/status";
import { useLatest } from "../lib/useLatest";
import "./capybara.css";
import type { Daylight, Scene, stage } from "./rig";
import { SCENES, type Of, type PhaseOf, type SceneName } from "./scenes";
import { claimTurn } from "./turn";

/** How long it looks at a pointer that no longer moves, and what it takes to look away. */
const LOOKS_MS = 3_000;
const BACK_MS = 1_500;

interface Props<S extends SceneName> {
  scene: S;
  /** What it shows, in words, when they are not the scene's own; empty, it is only decoration. */
  label?: string;
  /** The phase it waits in, over and over, until there is none. Without it the scene plays once. */
  phase?: PhaseOf<S>;
  /** The phase it goes straight to, each time this changes; without one to wait in, it plays that one and stays. */
  from?: PhaseOf<S>;
  /** How many things are in it, for a scene made of them. */
  count?: number;
  /** What it is drawn from, for a scene that is. */
  of?: Of<S>;
  /** It played to its end, where it stays still. */
  onEnd?: () => void;
  /** Makes it a button: it answers in another way each time, while it waits in its phase or is still. */
  touch?: boolean;
  /** It has been seen: only where it stays shows. */
  seen?: boolean;
  /** With the light of the hour behind it, in the light theme. */
  daylight?: boolean;
  /** The viewBox it is seen in, filled to the edges of its place; what does not fit there is cut. */
  fills?: string;
  /** Who moves when two are on screen: the highest. */
  priority?: number;
  /** What it shows while another one moves. */
  waiting?: "still" | "nothing";
}

interface Loaded {
  name: SceneName;
  /** What it was made with, as text. */
  made?: string;
  scene: Scene;
  stage: typeof stage;
  daylight?: Daylight;
}

/** studyAid's capybara. It only draws while it is on screen and something in it goes on; with reduced motion it is still,
 * as its phase begins or, if it plays once, ended. */
export function Capybara<S extends SceneName>(props: Props<S>) {
  const { scene, phase, from, count, of, onEnd, touch, seen = false, daylight, fills, priority = 0, waiting = "still" } = props;
  const { t } = useTranslation();
  const name = useStatus().data?.capybaraName;
  const label = props.label ?? [name, t(`studyaid.view.capybara.${scene as SceneName}`)].filter(Boolean).join(". ");
  const svg = useRef<SVGSVGElement>(null);
  const uid = useId();
  const night = useMedia("(prefers-color-scheme: dark)");
  const motionless = useMedia("(prefers-reduced-motion: reduce)") || seen;
  const ended = useLatest(onEnd);
  const onTouch = useRef<(() => void) | undefined>(undefined);
  /** The last scene stays drawn until the next one is here. */
  const [loaded, setLoaded] = useState<Loaded>();
  const [shown, setShown] = useState(false);
  /** Where the scene is, and the night's own time: hidden or in the other theme, it goes on from there. */
  const place = useRef<{ of?: Loaded; from?: string; t: number; now: number; touches: number }>({ t: 0, now: 0, touches: 0 });

  const made = JSON.stringify(of ?? count);
  useEffect(() => {
    if (loaded?.name === scene && loaded.made === made) return;
    let current = true;
    void Promise.all([SCENES[scene](), import("./rig"), daylight ? import("./scenes/day") : undefined]).then(
      ([module, { stage }, daylight]) => {
        const drawn: Scene = module.default;
        if (current) setLoaded({ name: scene, made, scene: made === undefined ? drawn : drawn.of!(JSON.parse(made)), stage, daylight });
      },
    );
    return () => {
      current = false;
    };
  }, [scene, made, daylight, loaded]);

  const waitsIn = useLatest<string | undefined>(phase);
  // Motionless, there is no frame to hear in that it was told to go on.
  const stillPhase = motionless ? phase : undefined;
  useEffect(() => {
    if (loaded?.name !== scene) return;
    const { duration, phases, touches } = loaded.scene;
    const wait = () => (waitsIn.current ? phases?.[waitsIn.current] : undefined);
    const here = place.current;
    const still = (from && !wait() && phases?.[from][1]) || (loaded.scene.still ?? duration);
    // The same scene made again, a phone's for a screen's, goes on where it waits.
    const goesOnWaiting = here.of?.name === scene && wait();
    if (here.of !== loaded && !goesOnWaiting) here.t = 0;
    here.of = loaded;
    if (here.from !== from) {
      here.from = from;
      if (from && phases) here.t = phases[from][0];
    }
    const { seek, look } = loaded.stage(svg.current!, loaded.scene, uid, night, loaded.daylight, fills);
    const put = (t: number, touch?: number) => {
      here.t = t;
      seek(t, here.now, touch);
    };
    put((motionless && wait()?.[0]) || here.t);
    if (motionless) {
      setShown(true);
      if (here.t === still || wait()) return;
      put(still);
      ended.current?.();
      return;
    }

    let frame = 0;
    let before = 0;
    let visible = false;
    let release: (() => void) | undefined;
    /** What it is doing because of a click, and until when. */
    let touched: { t: number; end: number } | undefined;
    /** Until when it looks at the pointer and comes back from it. */
    let looking = 0;
    const goesOn = () => here.t !== still || touched || looking;

    const step = (time: number) => {
      // A slow frame is no jump.
      const passed = before ? Math.min(0.1, (time - before) / 1000) : 0;
      before = time;
      here.now += passed;
      if (touched && (touched.t += passed) >= touched.end) touched = undefined;
      if (looking && time > looking - BACK_MS) look!(0, 0);
      if (time > looking) looking = 0;
      const from = here.t;
      let t = from;
      if (from !== still || looking) {
        const [start, end] = wait() ?? [0, 0];
        t += passed;
        if (from < end && t >= end) t -= end - start;
        const ends = (from < still && t >= still) || Math.floor(t / duration) > Math.floor(from / duration);
        if (end) t %= duration;
        else if (ends && !looking) t = still;
      }
      put(t, touched?.t);
      if (goesOn()) frame = requestAnimationFrame(step);
      else leave();
      if (t === still && from !== still) ended.current?.();
    };
    const pause = () => {
      cancelAnimationFrame(frame);
      before = 0;
    };
    const leave = () => {
      pause();
      release?.();
      release = undefined;
    };
    const onTurn = (mine: boolean) => {
      const moved = before > 0;
      pause();
      setShown(mine);
      if (mine) return void (frame = requestAnimationFrame(step));
      touched = undefined;
      looking = 0;
      look?.(0, 0);
      // Cut halfway, it has played.
      const played = here.t !== still && moved && !wait();
      // Once where it waits, it rests there: what came before is told.
      const start = wait()?.[0] ?? Infinity;
      put(played || here.t === still ? still : here.t >= start ? start : 0);
      if (played) ended.current?.();
    };
    const go = () => {
      if (!visible || !goesOn()) return;
      release ??= claimTurn(priority, onTurn);
      // Without the turn there was nothing left to do.
      if (!goesOn()) leave();
    };
    const eye = new IntersectionObserver((entries) => {
      visible = entries.at(-1)!.isIntersecting;
      if (visible) go();
      else leave();
    });
    eye.observe(svg.current!);
    onTouch.current = () => {
      const start = wait()?.[0] ?? still;
      if (!touches || touched || here.t < start) return;
      const [t, end] = Object.values(touches)[here.touches++ % Object.keys(touches).length];
      touched = { t, end };
      go();
    };
    const watch = ({ pointerType, clientX, clientY, timeStamp }: PointerEvent) => {
      if (pointerType === "touch") return;
      const { left, top, width, height } = svg.current!.getBoundingClientRect();
      // From its eye, as far as a third of the window.
      look!(((clientX - left - width * 0.6) * 3) / innerWidth, ((clientY - top - height * 0.3) * 3) / innerHeight);
      looking = timeStamp + LOOKS_MS + BACK_MS;
      go();
    };
    if (look) window.addEventListener("pointermove", watch);
    return () => {
      eye.disconnect();
      window.removeEventListener("pointermove", watch);
      leave();
    };
  }, [loaded, scene, from, stillPhase, night, motionless, uid, fills, priority, ended, waitsIn]);

  return (
    <div className="capybara" data-hidden={(waiting === "nothing" && !shown) || undefined}>
      <svg
        ref={svg}
        viewBox={fills ?? loaded?.scene.viewBox ?? "128 130 800 655"}
        preserveAspectRatio={fills && "xMidYMid slice"}
        role={label && "img"}
        aria-label={label || undefined}
        aria-hidden={!label}
      />
      {/* With reduced motion a touch would do nothing. */}
      {touch && !motionless && (
        <Button
          className="capybara-touch"
          aria-label={name ? t("studyaid.view.capybara.touchNamed", { name }) : t("studyaid.view.capybara.touch")}
          onClick={() => onTouch.current?.()}
        />
      )}
    </div>
  );
}
