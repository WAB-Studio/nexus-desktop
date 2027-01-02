import archiveIcon from "@fluentui/svg-icons/icons/archive_20_regular.svg?raw";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { courseKey, syllabusPart } from "studyaid-client/programs";
import { LoadError } from "../../common/LoadError";
import { Menu } from "../../common/Menu";
import { Skeleton } from "../../common/Skeleton";
import { TabPanel, Tabs } from "../../common/Tabs";
import { useConfirm } from "../../common/useConfirm";
import { Asks } from "../common/Asks";
import { TrackLogos } from "../curriculum/CourseLogo";
import { useArchiveProgram, useCurriculum, useCurriculumProgress, useFocus } from "../curriculum/useCurriculum";
import { roadmapPrograms, unitStates } from "../lib/roadmap";
import { CourseDetail } from "./CourseDetail";
import { ProgramMap } from "./ProgramMap";

const PROGRAMS = "roadmap-programs";

/** A tab and a map per program, archived ones apart (the syllabus lists them). It opens on the one with a course in focus. */
export function ProgramsView() {
  const { t } = useTranslation("home");
  const { data: all, error, refetch } = useCurriculum();
  const { data: progress } = useCurriculumProgress();
  const focus = useFocus();
  const data = useMemo(() => all && syllabusPart(all), [all]);
  const programs = useMemo(() => (data ? roadmapPrograms(data) : []), [data]);
  const states = useMemo(() => (data ? unitStates(data, progress) : new Map()), [data, progress]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const confirm = useConfirm();
  const archive = useArchiveProgram(() => setChosen(null));

  // The focus says which one to open on.
  if (!data || focus.isPending)
    return <div className="roadmap-message">{error && !data ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton />}</div>;
  if (!programs.length) return <p className="roadmap-message view-message">{t("roadmap.empty")}</p>;

  const inFocus = focus.data?.flatMap(({ tracks }) => tracks).filter((course) => course.inFocus) ?? [];
  const program =
    programs.find(({ id }) => id === chosen) ??
    programs.find(({ tracks }) => tracks.some(({ id }) => inFocus.some(({ track }) => track === id))) ??
    programs[0];
  const nameOf = ({ tracks }: typeof program) => tracks.map(({ name }) => name).join(" · ");
  const course = program.courses.find((each) => courseKey(each) === opened);
  return (
    <>
      <div className="roadmap-programs">
        <Tabs
          id={PROGRAMS}
          label={t("roadmap.programs")}
          tabs={programs.map((each) => ({
            value: each.id,
            label: (
              <>
                <TrackLogos tracks={each.tracks} />
                {nameOf(each)}
              </>
            ),
          }))}
          value={program.id}
          onChange={setChosen}
        />
        <Asks>
          <Menu
            label={t("roadmap.programActions")}
            items={[
              {
                label: t("roadmap.archive.action"),
                icon: archiveIcon,
                disabled: archive.isPending,
                onSelect: () =>
                  confirm.ask({
                    title: t("roadmap.archive.title", { name: nameOf(program) }),
                    description: t("roadmap.archive.description"),
                    confirm: t("roadmap.archive.confirm"),
                    onConfirm: () => archive.mutate({ course: courseKey(program.courses[0]), archived: true }),
                  }),
              },
            ]}
          />
        </Asks>
      </div>
      <TabPanel key={program.id} tabs={PROGRAMS} value={program.id} shown focusable={false} className="roadmap-program">
        <ProgramMap
          program={program}
          data={data}
          progress={progress}
          states={states}
          inFocus={inFocus.map(({ track, level }) => `${track}/${level}`)}
          onAbout={(about) => setOpened(courseKey(about))}
        />
      </TabPanel>
      {confirm.dialog}
      {course && <CourseDetail course={course} program={program} data={data} progress={progress} states={states} onClose={() => setOpened(null)} />}
    </>
  );
}
