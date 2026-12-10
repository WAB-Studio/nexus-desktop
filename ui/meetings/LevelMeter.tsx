import { useEffect, useRef, type CSSProperties } from "react";

/** Meeting Transcriber's scale: linear in dBFS from -60 to 0, the last 12 dB in the warning tone. */
const FLOOR = -60;
const HOT = -12;
const SCALE = [-60, -40, -20, -12, 0];
/** MT's ballistics: the bar rises at once (easing it would hide a clip) and falls 20 dB per 1.5 s. */
const FALL_DB_PER_MS = 20 / 1500;

/** Where a level sits on the meter, 0 to 100. */
const at = (db: number) => (Math.min(0, Math.max(FLOOR, db)) / -FLOOR + 1) * 100;

/**
 * A segmented bar lit up to the last block's peak, falling back slowly between blocks, with the loudest peak as a
 * marker and the dBFS scale under it. The fall runs on animation frames and writes the bar's width directly, so
 * React renders only once per reading.
 */
export function LevelMeter({ level, loudest, label }: { level: number | null; loudest: number | null; label: string }) {
  const bar = useRef<HTMLDivElement>(null);
  const shown = useRef(FLOOR);
  useEffect(() => {
    const read = level ?? FLOOR;
    const draw = () => bar.current?.style.setProperty("--meter-at", `${at(shown.current)}%`);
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

  const hotAt = { "--meter-hot-at": `${at(HOT)}%` } as CSSProperties;
  return (
    <div className="meter" style={hotAt}>
      <div ref={bar} className="meter-bar" role="meter" aria-label={label} aria-valuemin={FLOOR} aria-valuemax={0} aria-valuenow={level ?? FLOOR}>
        <span className="meter-track" />
        <span className="meter-level" />
        {loudest !== null && loudest > FLOOR && <span className="meter-peak" style={{ left: `${at(loudest)}%` }} />}
      </div>
      <div className="meter-scale" aria-hidden>
        {SCALE.map((db) => (
          <span key={db} className={db >= HOT ? "hot" : undefined} style={{ left: `${at(db)}%` }}>
            {db}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Below this a channel reads as "nothing". */
export const SILENCE = FLOOR;
