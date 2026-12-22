// How far a course or a topic is, drawn: they fill from zero as they appear.
import { useTranslation } from "react-i18next";
import { percent } from "../lib/syllabus";
import { mix } from "../lib/trackColor";
import "./pieces.css";

/** A progress bar (0 to 1), in a track's color or the accent, and green once full. */
export function Bar({ value, label, color }: { value: number; label: string; color?: string }) {
  const share = Math.min(1, value);
  return (
    <div className="course-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <div className="fill" data-full={value >= 1 || undefined} style={{ width: percent(share), background: value < 1 ? color : undefined }} />
    </div>
  );
}

/** A depth as short bars, `reached` of them filled one after another. Without a `label` its name must be beside it. */
export function DepthBars({ reached, of = 3, color, label }: { reached: number; of?: number; color: string; label?: string }) {
  return (
    <span className="depth-bars" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {Array.from({ length: of }, (_, index) => (
        <span key={index} className="fill" style={{ background: index < reached ? color : mix(color, 25) }} />
      ))}
    </span>
  );
}

/** How many topics the course diagnostic placed and no exercise has practiced yet, kept apart from the practiced ones;
 * nothing when there are none. */
export function PlacedCount({ count }: { count: number }) {
  const { t } = useTranslation("home");
  if (!count) return null;
  return <span title={t("placed.hint")}>{t("placed.count", { count })}</span>;
}
