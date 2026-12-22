import type { UnitState } from "../lib/roadmap";
import { TRACK_LOCKED } from "../lib/trackColor";

/** The dot's box. */
export const DOT = 16;
const DASHES = "3 2.4";

/** A unit's dot, its box at (`x`, `y`): filled when done, a dashed ring lightly filled when the diagnostic placed it, a ring
 * with a core once started, a grey ring when open, a dashed one when locked. */
export function UnitDot({ x = 0, y = 0, state, color }: { x?: number; y?: number; state: UnitState; color: string }) {
  const at = { cx: x + DOT / 2, cy: y + DOT / 2 };
  const ring = { ...at, r: DOT / 2 - 2, strokeWidth: 2 };
  switch (state) {
    case "done":
      return <circle {...at} r={DOT / 2 - 1} fill={color} />;
    case "placed":
      return <circle {...ring} fill={color} fillOpacity={0.3} stroke={color} strokeDasharray={DASHES} />;
    case "started":
      return (
        <>
          <circle {...ring} fill="none" stroke={color} />
          <circle {...at} r={DOT / 2 - 5.5} fill={color} />
        </>
      );
    case "open":
      return <circle {...ring} fill="none" stroke="var(--color-text-faint)" />;
    case "locked":
      return <circle {...ring} fill="none" stroke={TRACK_LOCKED} strokeDasharray={DASHES} />;
  }
}
