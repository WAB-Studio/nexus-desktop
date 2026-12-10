/** The meter's range, as Meeting Transcriber draws it: -60 to 0 dBFS, the last 12 dB in the warning tone. */
const FLOOR = -60;
const HOT = -12;
const BARS = 120;
const SCALE = [-60, -40, -20, -12, 0];

/** Where a level sits on the meter, 0 to 100. */
const at = (db: number) => (Math.min(0, Math.max(FLOOR, db)) / -FLOOR + 1) * 100;

/** A long row of thin bars lit up to `level`, with a peak marker and the dBFS scale under it. */
export function LevelMeter({ level, peak, label }: { level: number | null; peak: number | null; label: string }) {
  const bars = Array.from({ length: BARS }, (_, i) => FLOOR + (-FLOOR * i) / BARS);
  return (
    <div className="meter">
      <div className="meter-bars" role="meter" aria-label={label} aria-valuemin={FLOOR} aria-valuemax={0} aria-valuenow={level ?? FLOOR}>
        {bars.map((db) => (
          <span key={db} className={`meter-bar${db >= HOT ? " hot" : ""}${level !== null && level > db ? " on" : ""}`} />
        ))}
        {peak !== null && peak > FLOOR && <span className="meter-peak" style={{ left: `${at(peak)}%` }} />}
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
