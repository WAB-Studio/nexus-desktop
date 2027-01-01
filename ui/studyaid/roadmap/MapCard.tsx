import infoIcon from "@fluentui/svg-icons/icons/info_20_regular.svg?raw";
import { useTranslation } from "react-i18next";
import type { Course, Curriculum, CurriculumProgress } from "studyaid-client/api";
import { CourseLogo } from "../curriculum/CourseLogo";
import { ManualLink } from "../curriculum/links";
import { PlacedCount } from "../curriculum/Progress";
import { arrowHead, CARD, NODE, rounded, type Card } from "../lib/programMap";
import { courseName, courseShare, isSketch, topicCounts, type UnitState } from "../lib/roadmap";
import { percent } from "../lib/syllabus";
import { TRACK_LOCKED, trackColor } from "../lib/trackColor";
import { DOT, UnitDot } from "./UnitDot";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { Capybara } from "../capybara/Capybara";

interface MapCardProps {
  card: Card;
  data: Curriculum;
  progress: CurriculumProgress | undefined;
  states: Map<string, UnitState>;
  onAbout: (course: Course) => void;
  /** The unit the capybara is at, and the one it comes from as that one is done. */
  swims?: { at: string; from?: string };
}

/** A course on the map: its units as nodes with their links, or a sketch's outline. */
export function MapCard({ card, data, progress, states, onAbout, swims }: MapCardProps) {
  const { t } = useTranslation("home");
  const { course, sub, x, y, w, h } = card;
  const name = courseName(course, data);
  const color = trackColor(data, course.track);
  const share = courseShare(course, progress);
  const sketch = isSketch(course);
  return (
    <section className="map-card" aria-label={name} data-sketch={sketch || undefined} style={{ left: x, top: y, width: w, height: h }}>
      <header className="map-card-head" style={{ height: CARD.head }}>
        <CourseLogo track={course.track} level={course.level} size="lg" />
        <div className="map-card-text">
          <h3 className="map-card-name" title={name}>
            {name}
          </h3>
          <span className="map-card-size">
            {sketch
              ? t("courseCard.sketch", { count: course.outline.length })
              : t("courseCard.modules", { count: course.units.length, percent: percent(share) })}
            {!sketch && (
              <span className="map-card-bar" aria-hidden>
                <span style={{ width: percent(share), background: color }} />
              </span>
            )}
          </span>
        </div>
        <ManualLink course={course} progress={progress} iconOnly />
        <Button
          className="button button-small button-icon"
          aria-label={`${t("roadmap.about")}: ${name}`}
          title={t("roadmap.about")}
          onClick={() => onAbout(course)}
        >
          <Icon svg={infoIcon} />
        </Button>
      </header>
      {sketch ? (
        <ol className="map-outline">
          {course.outline.map((topic) => (
            <li key={topic} title={topic} style={{ height: NODE.line }}>
              <span>{topic}</span>
            </li>
          ))}
        </ol>
      ) : (
        <>
          <svg className="map-links" width={w} height={h} aria-hidden>
            {sub.edges.map(({ from, to, points }) => {
              const stroke = states.get(to) === "locked" ? TRACK_LOCKED : color;
              return (
                <g key={`${from}>${to}`}>
                  <path d={rounded(points, 8)} fill="none" strokeWidth={2} stroke={stroke} />
                  <path d={arrowHead(points.at(-1)!)} fill={stroke} />
                </g>
              );
            })}
          </svg>
          {sub.nodes.map(({ unit, ...node }) => {
            const count = topicCounts(unit.topics.filter((topic) => !topic.retired), progress?.topics);
            const state = states.get(unit.id)!;
            return (
              <div
                key={unit.id}
                className="map-unit"
                data-state={state}
                title={unit.name}
                style={{ left: node.x, top: node.y, width: node.w, height: node.h, borderColor: state === "started" ? color : undefined }}
              >
                <svg width={DOT} height={DOT} aria-hidden>
                  <UnitDot state={state} color={color} />
                </svg>
                <div className="map-unit-text">
                  <span className="map-unit-name">{unit.name}</span>
                  <span className="map-unit-topics">
                    {t("courseCard.unitTopics", { done: count.practiced, count: count.total })}
                    <PlacedCount count={count.placed} />
                  </span>
                </div>
              </div>
            );
          })}
          {swims && <Swimmer {...swims} sub={sub} />}
        </>
      )}
    </section>
  );
}

/** Over the top edge of the unit the student is at; from the one just done, it swims there. */
function Swimmer({ at, from, sub }: { at: string; from?: string; sub: Card["sub"] }) {
  const [there, before] = [at, from].map((id) => sub.nodes.find(({ unit }) => unit.id === id));
  if (!there) return null;
  const end = `${there.x + there.w - 34} ${there.y}`;
  const d = before
    ? `M${before.x + before.w - 34} ${before.y}C${before.x + before.w + 20} ${before.y} ${there.x - 20} ${there.y} ${there.x + 20} ${there.y}L${end}`
    : `M${there.x + 20} ${there.y}L${end}`;
  return (
    <div className="map-swimmer">
      <Capybara scene="swim" of={{ d, w: sub.w, h: sub.h, from: 0, to: 1, scale: 0.8, still: !before }} seen={!before} label="" />
    </div>
  );
}
