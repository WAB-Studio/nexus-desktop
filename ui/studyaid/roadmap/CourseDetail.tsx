import { useTranslation } from "react-i18next";
import type { Course, Curriculum, CurriculumProgress } from "studyaid-client/api";
import { Dialog } from "../../common/Dialog";
import { Capybara } from "../capybara/Capybara";
import { CourseAbout } from "../curriculum/CourseIntro";
import { CourseLogo } from "../curriculum/CourseLogo";
import { ManualLink } from "../curriculum/links";
import { PlacedCount } from "../curriculum/Progress";
import { rounded, unitLanes, type Point } from "../lib/programMap";
import { courseName, courseShare, isSketch, phases, roman, topicCounts, type UnitState } from "../lib/roadmap";
import { percent } from "../lib/syllabus";
import { TRACK_LOCKED, trackColor } from "../lib/trackColor";
import { DOT, UnitDot } from "./UnitDot";

interface Props {
  course: Course;
  data: Curriculum;
  progress: CurriculumProgress | undefined;
  states: Map<string, UnitState>;
}

/** A course opened from the map: what it is, the way to its manual and to change it, and its units or a sketch's outline. */
export function CourseDetail({ program, onClose, ...props }: Props & { program: Curriculum; onClose: () => void }) {
  const { course, data, progress } = props;
  const { t } = useTranslation("home");
  const name = courseName(course, data);
  const sketch = isSketch(course);
  const track = data.tracks.find(({ id }) => id === course.track);
  const wears = track?.targetLanguage ? "scarf" : track?.languages.length ? "glasses" : undefined;
  const facts = {
    track: track?.name ?? course.track,
    phase: roman(phases(program).get(`${course.track}/${course.level}`) ?? 1),
  };
  return (
    <Dialog title={name} titleHidden onClose={onClose}>
      <div className="course-detail">
        <div className="course-detail-head">
          <CourseLogo track={course.track} level={course.level} size="xl" />
          <div>
            <h2>{name}</h2>
            <span className="course-detail-facts">
              {sketch
                ? t("courseCard.detailSketch", facts)
                : t("courseCard.detailBuilt", { ...facts, count: course.units.length, percent: percent(courseShare(course, progress)) })}
            </span>
          </div>
          {wears && <Capybara scene="dressed" of={wears} label="" />}
        </div>
        {sketch ? (
          <ol className="course-detail-outline">
            {course.outline.map((topic) => (
              <li key={topic}>{topic}</li>
            ))}
          </ol>
        ) : (
          <>
            <ManualLink course={course} progress={progress} />
            <CourseAbout course={course} data={data} />
            <UnitList {...props} />
          </>
        )}
      </div>
    </Dialog>
  );
}

const ROW = 52;
const LANE = { first: DOT, gap: 20, step: 12, after: 18 };

/** A built course's units top to bottom, a dot each on one line; a link that skips rows takes a lane beside it. */
function UnitList({ course, data, progress, states }: Props) {
  const color = trackColor(data, course.track);
  const { units, links, lanes } = unitLanes(course);
  const gutter = LANE.first + (lanes ? LANE.gap + (lanes - 1) * LANE.step : 0) + LANE.after;
  const middle = (index: number) => index * ROW + ROW / 2;
  return (
    <div className="unit-list">
      <svg width={gutter} height={units.length * ROW} aria-hidden>
        {links.map(({ from, to, lane }) => {
          const x = LANE.first + LANE.gap + lane * LANE.step;
          const [start, end]: Point[] = [[LANE.first, middle(from)], [LANE.first, middle(to)]];
          return (
            <path
              key={`${from}>${to}`}
              d={rounded(lane < 0 ? [start, end] : [start, [x, start[1]], [x, end[1]], end], 8)}
              fill="none"
              strokeWidth={2}
              stroke={states.get(units[to].id) === "locked" ? TRACK_LOCKED : color}
            />
          );
        })}
        {units.map((unit, index) => (
          <g key={unit.id}>
            {/* The lines end behind a dot that is not filled. */}
            <circle cx={LANE.first} cy={middle(index)} r={DOT / 2 - 1} className="unit-list-gap" />
            <UnitDot x={LANE.first - DOT / 2} y={middle(index) - DOT / 2} state={states.get(unit.id)!} color={color} />
          </g>
        ))}
      </svg>
      <ol>
        {units.map((unit) => {
          const count = topicCounts(unit.topics.filter((topic) => !topic.retired), progress?.topics);
          return (
            <li key={unit.id} data-state={states.get(unit.id)} style={{ height: ROW }}>
              <span className="unit-list-name" title={unit.name}>
                {unit.name}
              </span>
              <span className="unit-list-count">
                <PlacedCount count={count.placed} />
                <span>
                  {count.practiced}/{count.total}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
