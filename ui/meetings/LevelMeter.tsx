import { useEffect, useRef, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import "./LevelMeter.css";

/** Meeting Transcriber's scale: linear in dBFS from -60 to 0, the last 12 dB in the warning tone. */
const FLOOR = -60;
const HOT = -12;
const SCALE = [-60, -40, -20, -12, 0];
/** MT's ballistics: the bar rises at once (easing it would hide a clip) and falls 20 dB per 1.5 s. */
const BAR_FALL_DB_PER_MS = 20 / 1500;
/** The peak marker stays a second at the loudest block, then falls back 10 dB per second. */
const PEAK_HOLD_MS = 1000;
const PEAK_FALL_DB_PER_MS = 10 / 1000;
const FRAME_MS = 1000 / 30;

/** Where a level sits on the meter, 0 to 100. */
const at = (db: number) => (Math.min(0, Math.max(FLOOR, db)) / -FLOOR + 1) * 100;
const stillMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A segmented bar lit up to the last block's peak, a peak-hold marker, the dBFS scale under it and the readings
 * under that: `said` on the left, the held peak on the right. A loop at about 30 fps writes the bar, the marker and
 * the peak's words straight into the DOM, so React renders only once per reading. Every row has a fixed height, so
 * nothing moves with the sound.
 */
export function LevelMeter({ level, said, label }: { level: number | null; said: number | null; label: string }) {
  const { t } = useTranslation();
  const bar = useRef<HTMLDivElement>(null);
  const peakWords = useRef<HTMLSpanElement>(null);
  const read = useRef(FLOOR);
  const tick = useRef<(now: number) => void>(() => {});

  useEffect(() => {
    let shown = FLOOR;
    let peak = FLOOR;
    let heldUntil = 0;
    let last = performance.now();
    tick.current = (now) => {
      const elapsed = now - last;
      last = now;
      // Reduced motion: no fall at all, the bar and the marker jump to the level.
      const still = stillMotion();
      const level = read.current;
      shown = level >= shown || still ? level : Math.max(level, shown - BAR_FALL_DB_PER_MS * elapsed);
      if (level >= peak) {
        peak = level;
        heldUntil = now + PEAK_HOLD_MS;
      } else if (now >= heldUntil) {
        peak = still ? level : Math.max(level, peak - PEAK_FALL_DB_PER_MS * elapsed);
      }
      const heard = peak > FLOOR;
      bar.current?.style.setProperty("--meter-at", `${at(shown)}%`);
      bar.current?.style.setProperty("--meter-peak-at", `${at(peak)}%`);
      bar.current?.toggleAttribute("data-peak", heard);
      if (peakWords.current) peakWords.current.textContent = heard ? t("meetings.recorder.peak", { value: peak.toFixed(1) }) : "";
    };
    if (typeof requestAnimationFrame === "undefined") return;
    let drawn = 0;
    let frame = requestAnimationFrame(function loop(now) {
      if (now - drawn >= FRAME_MS) {
        drawn = now;
        tick.current(now);
      }
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  }, [t]);

  // A reading lands at once; the loop only lets it fall.
  useEffect(() => {
    read.current = level ?? FLOOR;
    tick.current(performance.now());
  }, [level]);

  const hotAt = { "--meter-hot-at": `${at(HOT)}%` } as CSSProperties;
  return (
    <div className="meter" style={hotAt}>
      <div ref={bar} className="meter-bar" role="meter" aria-label={label} aria-valuemin={FLOOR} aria-valuemax={0} aria-valuenow={level ?? FLOOR}>
        <span className="meter-track" />
        <span className="meter-level" />
        <span className="meter-peak" />
      </div>
      <div className="meter-scale" aria-hidden>
        {SCALE.map((db) => (
          <span key={db} className={db === HOT ? "hot" : undefined} style={{ left: `${at(db)}%` }}>
            {db}
          </span>
        ))}
      </div>
      <p className="meter-readout">
        <span>
          {said !== null && said > FLOOR ? t("meetings.recorder.dbfs", { value: said.toFixed(1) }) : t("meetings.recorder.nothing")}
        </span>
        <span ref={peakWords} className="meter-readout-peak" />
      </p>
    </div>
  );
}
