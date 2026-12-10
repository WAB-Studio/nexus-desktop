import { useEffect, useRef } from "react";
import "./LevelMeter.css";

/** The scale: linear in dBFS from -60 to 0. The ring turns amber from -18 dB and coral from -6 dB. */
const FLOOR = -60;
const AMBER = -18;
const CORAL = -6;
/** The ring runs from 7 to 5 o'clock: 300 degrees for the whole scale. */
const SWEEP_DEG = 300;
/** MT's ballistics: the ring rises at once (easing it would hide a clip) and falls 20 dB per 1.5 s. */
const FALL_DB_PER_MS = 20 / 1500;

/** Where a level sits on the scale, 0 to 1. */
const at = (db: number) => Math.min(0, Math.max(FLOOR, db)) / -FLOOR + 1;
const zone = (db: number) => (db >= CORAL ? "coral" : db >= AMBER ? "amber" : "pink");

/**
 * A speaker cone with its level as a thick ring around it, lit up to the last block's peak and falling back slowly
 * between blocks. The fall runs on animation frames and writes the ring directly, so React renders only once per
 * reading.
 */
export function LevelMeter({ level, label }: { level: number | null; label: string }) {
  const cone = useRef<HTMLDivElement>(null);
  const shown = useRef(FLOOR);
  useEffect(() => {
    const read = level ?? FLOOR;
    const draw = () => {
      const element = cone.current;
      if (!element) return;
      element.style.setProperty("--meter-turn", `${at(shown.current) * SWEEP_DEG}deg`);
      element.dataset.zone = zone(shown.current);
    };
    if (read >= shown.current || typeof requestAnimationFrame === "undefined") {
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
    <div ref={cone} className="cone" role="meter" aria-label={label} aria-valuemin={FLOOR} aria-valuemax={0} aria-valuenow={level ?? FLOOR}>
      <span className="cone-body" aria-hidden>
        <span className="cone-core" />
      </span>
    </div>
  );
}

/** Below this a channel reads as "nothing". */
export const SILENCE = FLOOR;
