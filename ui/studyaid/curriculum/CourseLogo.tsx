import type { Course } from "studyaid-client/api";
import "./pieces.css";
import { useCurriculum } from "./useCurriculum";

const SVG_NS = 'xmlns="http://www.w3.org/2000/svg"';

/** As an <img> source: scripts never run there, on top of the server's own check. */
export const dataUri = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.includes("xmlns=") ? svg : svg.replace("<svg", `<svg ${SVG_NS}`))}`;

type Size = "sm" | "md" | "lg" | "xl";

/**
 * A logo, or the initial of `name` without one. In the dark theme it shows its dark pair; without one, the light logo on
 * a light plate, so dark shapes stay visible. Decorative: the name is beside it.
 */
export const Logo = ({ name, logo, logoDark, size }: Pick<Course, "logo" | "logoDark"> & { name: string; size: Size }) => (
  <span aria-hidden className={`course-logo course-logo-${size}`} data-look={logo ? (logoDark ? "pair" : "plate") : "initial"}>
    {logo ? <img src={dataUri(logo)} alt="" draggable={false} /> : name.charAt(0)}
    {logo && logoDark && <img src={dataUri(logoDark)} alt="" draggable={false} />}
  </span>
);

/** A course's logo from the syllabus, or the track's initial when it has none. */
export function CourseLogo(props: {
  track: string;
  /** The course's level; without it, the track's first course. */
  level?: number | null;
  /** Logos not saved yet (a pending proposal); without a `logo`, they come from the syllabus. */
  preview?: Pick<Course, "logo" | "logoDark">;
  /** `sm`, beside a line of text, by default. */
  size?: Size;
}) {
  const { track, level, preview, size = "sm" } = props;
  const { data } = useCurriculum();
  const courses = data?.courses.filter((course) => course.track === track) ?? [];
  const saved = level == null ? courses[0] : courses.find((course) => course.level === level);
  const { logo, logoDark } = (preview?.logo ? preview : saved) ?? {};
  const name = data?.tracks.find(({ id }) => id === track)?.name ?? track;
  return <Logo name={name} logo={logo} logoDark={logoDark} size={size} />;
}

/** The logos of a program's tracks. */
export const TrackLogos = ({ tracks, size }: { tracks: { id: string }[]; size?: "sm" | "md" }) => (
  <span className="track-logos">
    {tracks.map(({ id }) => (
      <CourseLogo key={id} track={id} size={size} />
    ))}
  </span>
);
