import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { mix } from "../lib/trackColor";
import "./week.css";

// In the drawing's own units.
const CENTER = 60;
const RING = { radius: 48, width: 14, gap: 4 };
/** What was done beyond a target, around it. */
const EXTRA = { radius: 58, width: 4 };

/** The week as a ring: a piece per exercise asked, in its track's color and faint until it is done, and one outside for
 * each done beyond a target. `before`: how many were done when it was last seen, or nothing is won. */
export function WeekRing({ met, tracks }: { met: boolean; tracks: { done: number; target: number; color: string; before?: number }[] }) {
  const { t } = useTranslation("home");
  const target = tracks.reduce((sum, track) => sum + track.target, 0);
  if (target === 0) return null;
  const done = tracks.reduce((sum, track) => sum + Math.min(track.done, track.target), 0);
  const pieces = tracks.flatMap((track) =>
    Array.from({ length: track.target }, (_, index) => ({
      color: index < track.done ? track.color : mix(track.color, 22),
      won: index < track.done && index >= (track.before ?? track.done),
    })),
  );
  const extra = tracks.flatMap(({ done, target, color }) => Array.from({ length: Math.max(0, done - target) }, () => color));
  // Celebrated once the whole week is met: before that, the other tracks come first.
  const celebrated = met && extra.length > 0;
  const figure = `${done}/${target}`;
  const extraText = t("weekly.extra", { count: extra.length });
  return (
    <svg
      className="week-ring"
      viewBox="-4 -4 128 128"
      role="img"
      aria-label={[t("weekly.ringLabel", { done, count: target }), extra.length > 0 && extraText].filter(Boolean).join(", ")}
    >
      {pieces.map(({ color, won }, index) => (
        // A new key once it is won, so what is won while it shows is drawn too.
        <Piece key={`${index}-${won}`} {...RING} color={color} index={index} of={pieces.length} order={index} look={won ? "won" : undefined} />
      ))}
      {extra.map((color, index) => (
        <Piece
          key={`extra-${index}`}
          {...EXTRA}
          gap={RING.gap}
          color={color}
          index={index}
          of={Math.max(pieces.length, extra.length)}
          order={pieces.length + index}
          look={celebrated ? "celebrated" : "extra"}
        />
      ))}
      <text x={CENTER} y="62" textAnchor="middle" fontSize={figure.length > 4 ? 24 : 28} className="week-figure">
        {figure}
      </text>
      <text x={CENTER} y="80" textAnchor="middle" fontSize="11" className="week-unit">
        {celebrated ? extraText : t("weekly.exercises", { count: target })}
      </text>
    </svg>
  );
}

function Piece(props: { radius: number; width: number; gap: number; color: string; index: number; of: number; order: number; look?: string }) {
  const { radius, width, gap, color, index, of, order, look } = props;
  const around = 2 * Math.PI * radius;
  const length = around / of;
  return (
    <circle
      className="week-piece"
      data-look={look}
      style={{ "--order": order, color } as CSSProperties}
      cx={CENTER}
      cy={CENTER}
      r={radius}
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeDasharray={`${Math.max(0.5, length - (of > 1 ? gap : 0))} ${around}`}
      strokeDashoffset={-index * length}
      transform={`rotate(-90 ${CENTER} ${CENTER})`}
    />
  );
}
