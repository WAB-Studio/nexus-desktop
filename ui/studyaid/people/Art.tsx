// What a profile is shown with. Another student's drawing may hold anything: one that does not pass the server's own
// check is not drawn, and one that does is only ever an `<img>`, so nothing in it reaches the page.
import personIcon from "@fluentui/svg-icons/icons/person_20_regular.svg?raw";
import { useMemo, type ReactNode } from "react";
import { artErrors } from "studyaid-client/art";
import { ArtBody, type Art, type ArtSlot, type PathCard } from "studyaid-client/community";
import { Icon } from "../../common/Icon";
import { Capybara } from "../capybara/Capybara";
import { WIDE } from "../capybara/scenes";
import { dataUri } from "../curriculum/CourseLogo";
import "./people.css";
import { MAP, transitMap } from "./transitMap";

/** Its address for an `<img>`; null without one that may be shown. */
export function sourceOf(slot: ArtSlot, art: Art | null | undefined): string | null {
  if (!art || !ArtBody.safeParse({ art }).success) return null;
  if (art.kind === "image") return art.src;
  return artErrors(slot, art.svg).length ? null : dataUri(art.svg);
}

const useSource = (slot: ArtSlot, art: Art | null | undefined) => useMemo(() => sourceOf(slot, art), [slot, art]);

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] ?? "")
    .join("");

/** Decorative: the name is beside it. `--avatar` says its size. */
export function Avatar({ name, avatar }: { name: string; avatar: Art | null | undefined }) {
  const source = useSource("avatar", avatar);
  return (
    <span aria-hidden className="avatar">
      {source ? <img src={source} alt="" draggable={false} /> : initials(name) || <Icon svg={personIcon} />}
    </span>
  );
}

function TransitMap({ names }: { names: string[] }) {
  const lines = useMemo(() => transitMap(names), [names]);
  return (
    <svg className="transit-map" viewBox={`0 0 ${MAP.width} ${MAP.height}`} preserveAspectRatio="xMidYMid slice">
      {lines.map(({ d, color }) => (
        <path key={d} d={d} style={{ stroke: `var(--color-track-${color})` }} />
      ))}
      {lines.flatMap(({ stations }) => stations.map(({ x, y }) => <circle key={`${x} ${y}`} cx={x} cy={y} r="11" />))}
    </svg>
  );
}

export interface CoverOf {
  name: string;
  handle: string;
  avatar: Art | null;
  banner: Art | null;
  /** Their published ones: the lines of the banner drawn without one. */
  paths: Pick<PathCard, "name">[];
}

const FRAMES: Record<ArtSlot, string> = { banner: WIDE, avatar: "110 60 890 890" };

/** Over what is being drawn again. */
const Painting = ({ slot }: { slot: ArtSlot }) => (
  <div className="cover-busy">
    <Capybara scene="paints" fills={FRAMES[slot]} phase="paint" daylight label="" />
  </div>
);

/** The banner with the avatar over its corner. `busy`: the ones being drawn. */
export function Cover({ of, busy = [], children }: { of: CoverOf; busy?: ArtSlot[]; children?: ReactNode }) {
  const banner = useSource("banner", of.banner);
  const names = useMemo(() => (of.paths.length ? of.paths.map(({ name }) => name) : [of.handle]), [of.paths, of.handle]);
  return (
    <div className="cover">
      <div aria-hidden className="cover-banner">
        {banner ? <img src={banner} alt="" draggable={false} /> : <TransitMap names={names} />}
        {busy.includes("banner") && <Painting slot="banner" />}
      </div>
      <div className="cover-avatar">
        <Avatar name={of.name} avatar={of.avatar} />
        {busy.includes("avatar") && <Painting slot="avatar" />}
      </div>
      {children}
    </div>
  );
}
