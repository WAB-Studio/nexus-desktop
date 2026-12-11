import { useEffect, useRef } from "react";
import "./LevelMeter.css";

/** The scale: linear in dBFS from -60 to 0. */
const FLOOR = -60;
/** Above this the halo tints towards amber: near clipping. */
const HOT = -3;
/** At 0 dB the halo's radius is this many times the cone's; at silence it sits at the cone's edge. Wide enough that
 * -6 dB and -28 dB are plainly different rings; `--cone-halo-max` in the tokens is the same number. */
const HALO_MAX = 1.9;
/** A peak meter's release: the halo rises at once and falls 25 dB per second. */
const FALL_DB_PER_MS = 25 / 1000;

/** The halo's scale for a level, against its box, which is reserved at the largest size. */
const scale = (db: number) => (1 + (HALO_MAX - 1) * (Math.min(0, Math.max(FLOOR, db)) / -FLOOR + 1)) / HALO_MAX;
const stillMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A speaker seen from the front: a pink cone with a navy dust cap, and the sound as a translucent halo behind it that
 * grows with the level. The release runs on animation frames and writes the halo's transform directly, so React
 * renders only once per reading; with reduced motion it just shows the current level.
 */
export function LevelMeter({ level, label }: { level: number | null; label: string }) {
  const halo = useRef<HTMLSpanElement>(null);
  const shown = useRef(FLOOR);
  useEffect(() => {
    const read = level ?? FLOOR;
    const draw = () => {
      const element = halo.current;
      if (!element) return;
      element.style.setProperty("--halo-scale", String(scale(shown.current)));
      element.toggleAttribute("data-hot", shown.current > HOT);
    };
    if (read >= shown.current || typeof requestAnimationFrame === "undefined" || stillMotion()) {
      shown.current = read;
      draw();
      return;
    }
    let last = performance.now();
    let frame = requestAnimationFrame(function fall(now) {
      shown.current = Math.max(read, FLOOR, shown.current - FALL_DB_PER_MS * (now - last));
      last = now;
      draw();
      if (shown.current > read) frame = requestAnimationFrame(fall);
    });
    return () => cancelAnimationFrame(frame);
  }, [level]);

  return (
    <div className="cone" role="meter" aria-label={label} aria-valuemin={FLOOR} aria-valuemax={0} aria-valuenow={level ?? FLOOR}>
      <span ref={halo} className="cone-halo" aria-hidden />
      <span className="cone-body" aria-hidden>
        <span className="cone-cap" />
      </span>
    </div>
  );
}

/** Below this a channel has no level to show. */
export const SILENCE = FLOOR;
