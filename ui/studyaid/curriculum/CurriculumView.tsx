import versionsIcon from "@fluentui/svg-icons/icons/history_20_regular.svg?raw";
import jsonIcon from "@fluentui/svg-icons/icons/braces_20_regular.svg?raw";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { syllabusPart } from "studyaid-client/programs";
import { Dialog } from "../../common/Dialog";
import { LoadError } from "../../common/LoadError";
import { Menu } from "../../common/Menu";
import { Skeleton } from "../../common/Skeleton";
import { api, keys } from "../data/client";
import { trackInfo, type TrackInfo } from "../lib/syllabus";
import { ArchivedPrograms } from "./ArchivedPrograms";
import "./curriculum.css";
import { StudyHours } from "./StudyHours";
import { SwapDialog } from "./SwapDialog";
import { TrackDetail } from "./TrackDetail";
import { TrackRow } from "./TrackRow";
import { useCurriculum, useCurriculumProgress, useFocus } from "./useCurriculum";
import { Versions } from "./Versions";

type Opened = { kind: "versions"; track: string | null } | { kind: "json" } | { kind: "swap"; incoming: TrackInfo };

/** The syllabus, to read: its tracks, and the courses of the chosen one down to each topic. It changes through the course
 * designer: `onAsk` opens it with a text written. */
export function CurriculumView({ onAsk }: { onAsk: (text: string) => void }) {
  const { t } = useTranslation("settings");
  const { data, error, refetch } = useCurriculum();
  const { data: progress } = useCurriculumProgress();
  const focus = useFocus();
  const queries = useQueryClient();
  const [chosen, setChosen] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const close = () => setOpened(null);
  const pin = useMutation({
    mutationFn: api.setPinned,
    onSuccess: (next) => {
      queries.setQueryData(keys.focus, next);
      void queries.invalidateQueries({ queryKey: keys.weekly });
    },
  });

  // The focus says which track to open on.
  if (!data || focus.isPending) return error && !data ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton />;

  const views = focus.data?.flatMap(({ tracks }) => tracks) ?? [];
  const pinned = views.filter((view) => view.pinned).map(({ track }) => track);
  const { tracks, courses } = syllabusPart(data);
  const infos = tracks
    .map((track) =>
      trackInfo(
        track,
        courses.filter((course) => course.track === track.id).sort((a, b) => a.level - b.level),
        views.find((view) => view.track === track.id),
        progress,
      ),
    )
    .sort((a, b) => Number(Boolean(a.view?.completed)) - Number(Boolean(b.view?.completed)));
  // Until the student chooses, the first one in course.
  const start = chosen ?? views.find(({ inFocus }) => inFocus)?.track;
  const selected = infos.find(({ track }) => track.id === start) ?? infos.at(0);
  const inCourse = infos.filter(({ view }) => view?.inFocus);
  const build = ({ next, track }: TrackInfo) => onAsk(t("curriculum.ask.build", { level: next, id: track.id, name: track.name }));

  return (
    <div className="syllabus">
      <section aria-label={t("curriculum.tracks")} className="syllabus-tracks">
        <header className="syllabus-header">
          <div>
            <h2>{t("curriculum.tracks")}</h2>
            <p className="syllabus-note">{t("curriculum.tracksHint")}</p>
          </div>
          <Menu
            label={t("curriculum.syllabusActions")}
            items={[
              { label: t("curriculum.allVersions"), icon: versionsIcon, onSelect: () => setOpened({ kind: "versions", track: null }) },
              { label: t("curriculum.viewJson"), icon: jsonIcon, onSelect: () => setOpened({ kind: "json" }) },
            ]}
          />
        </header>
        <StudyHours />
        {infos.length === 0 ? (
          <p className="view-message">{t("curriculum.noTracks")}</p>
        ) : (
          <ul className="syllabus-list rise-list">
            {infos.map((info) => {
              const { track, view, current } = info;
              const waits = !view || view.inFocus || view.level === null || view.waiting;
              return (
                <TrackRow
                  key={track.id}
                  info={info}
                  progress={progress}
                  selected={info === selected}
                  onSelect={() => setChosen(track.id)}
                  onBuild={() => build(info)}
                  onRebuild={() => onAsk(t("curriculum.ask.rebuild", { level: current, id: track.id }))}
                  onPutInCourse={waits || !inCourse.length ? undefined : () => setOpened({ kind: "swap", incoming: info })}
                  onTogglePin={() => pin.mutate(view?.pinned ? pinned.filter((id) => id !== track.id) : [...pinned, track.id])}
                  onVersions={() => setOpened({ kind: "versions", track: track.id })}
                />
              );
            })}
          </ul>
        )}
      </section>

      {selected && <TrackDetail key={selected.track.id} info={selected} progress={progress} onBuild={() => build(selected)} />}
      <ArchivedPrograms data={data} />

      {opened?.kind === "versions" && <Versions track={opened.track} onClose={close} />}
      {opened?.kind === "swap" && <SwapDialog incoming={opened.incoming.track} inCourse={inCourse} onClose={close} />}
      {opened?.kind === "json" && (
        <Dialog title={t("curriculum.json")} size="wide" onClose={close}>
          <pre className="syllabus-json" tabIndex={0}>
            {JSON.stringify(data, null, 2)}
          </pre>
        </Dialog>
      )}
    </div>
  );
}
