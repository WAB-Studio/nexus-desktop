import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { Course, Curriculum, CurriculumProgress } from "studyaid-client/api";
import { courseKey } from "studyaid-client/programs";
import { layoutMap, rounded } from "../lib/programMap";
import { roman, type UnitState } from "../lib/roadmap";
import { trackColor } from "../lib/trackColor";
import { useTextSize } from "../textSize";
import "./map.css";
import { MapCard } from "./MapCard";
import { Viewport } from "./Viewport";

interface ProgramMapProps {
  /** The program's part of the syllabus, and all of it (a track's color is its place in it). */
  program: Curriculum;
  data: Curriculum;
  progress: CurriculumProgress | undefined;
  states: Map<string, UnitState>;
  /** The courses in focus, by key: the first phase that has one is "now". */
  inFocus: string[];
  onAbout: (course: Course) => void;
}

/** A program's courses as a map: phases left to right, a row per track, each course a card with its units, and the links. */
export function ProgramMap({ program, data, progress, states, inFocus, onAbout }: ProgramMapProps) {
  const { t } = useTranslation("home");
  const [textSize] = useTextSize();
  const map = useMemo(() => layoutMap(program), [program]);
  // Without a course in focus no phase has a when.
  const now = Math.min(...inFocus.map((key) => map.phase.get(key) ?? Infinity));
  const when = (phase: number) =>
    phase === now ? t("roadmap.whenNow") : phase === now + 1 ? t("roadmap.whenNext") : phase > now ? t("roadmap.whenLater") : "";
  return (
    // The map's own sizes are fixed, so a bigger text opens it closer instead.
    <Viewport
      label={t("roadmap.mapLabel")}
      w={map.w}
      h={map.h}
      whole={Number(textSize) / 100}
      // From the phase before the one in course, what that one builds on; from the tracks' names for the first two.
      start={map.columns.slice(1).find(({ phase }) => phase === now - 1)?.x ?? 0}
    >
      {map.columns.map(({ phase, x, w }) => (
        <h2 key={phase} className="map-phase" style={{ left: x, width: w }}>
          {t("roadmap.phase", { phase: roman(phase) })}
          <span className="map-phase-when">{when(phase)}</span>
        </h2>
      ))}
      {map.tracks.slice(1).map(({ id, y }) => (
        <span key={id} className="map-row-line" style={{ top: y - 32 }} />
      ))}
      {/* One alone says no more than its card. */}
      {map.tracks.length > 1 &&
        map.tracks.map(({ id, y }) => (
          <span key={id} className="map-track" style={{ top: y }}>
            <span className="map-track-color" style={{ background: trackColor(data, id) }} />
            {data.tracks.find((track) => track.id === id)?.name}
          </span>
        ))}
      {map.cards.map((card) => (
        <MapCard key={courseKey(card.course)} card={card} data={data} progress={progress} states={states} onAbout={onAbout} />
      ))}
      <svg className="map-links" width={map.w} height={map.h} aria-hidden>
        <defs>
          <marker id="map-head" orient="auto" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" refX="6" refY="4" overflow="visible">
            <path d="M0 0.5 L6.5 4 L0 7.5 Z" fill="context-stroke" />
          </marker>
        </defs>
        {map.edges.map(({ kind, track, points }, index) => (
          <path
            key={index}
            className="map-link"
            data-kind={kind}
            d={rounded(points)}
            style={{ stroke: track && trackColor(data, track) }}
            markerEnd={kind === "alongside" ? undefined : "url(#map-head)"}
          />
        ))}
      </svg>
    </Viewport>
  );
}
