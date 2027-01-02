import unarchiveIcon from "@fluentui/svg-icons/icons/archive_arrow_back_20_regular.svg?raw";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Curriculum } from "studyaid-client/api";
import { courseKey } from "studyaid-client/programs";
import { Button } from "../../common/Button";
import { Disclosure } from "../../common/Disclosure";
import { Icon } from "../../common/Icon";
import { useConnected } from "../data/connection";
import { courseName, roadmapPrograms } from "../lib/roadmap";
import { TrackLogos } from "./CourseLogo";
import { trackRowId } from "./TrackRow";
import { useArchiveProgram } from "./useCurriculum";

/** The archived programs; one brought back comes with its tracks paused. */
export function ArchivedPrograms({ data }: { data: Curriculum }) {
  const { t } = useTranslation("settings");
  const unarchive = useArchiveProgram();
  const connected = useConnected();
  // The one brought back leaves here: the focus goes on to its row among the tracks, once it is there.
  const back = useRef<string>(undefined);
  useEffect(() => {
    const row = back.current && document.getElementById(trackRowId(back.current));
    if (!row) return;
    back.current = undefined;
    row.focus();
  });
  const archived = roadmapPrograms(data, true);
  if (!archived.length) return null;
  return (
    <Disclosure
      className="syllabus-archived"
      summary={
        <>
          <h2>{t("curriculum.archived.title")}</h2>
          <span className="syllabus-note">{archived.length}</span>
        </>
      }
    >
      <p className="syllabus-note">{t("curriculum.archived.hint")}</p>
      <ul className="syllabus-list">
        {archived.map(({ id, tracks, courses }) => {
          const name = tracks.map((track) => track.name).join(" · ");
          return (
            <li key={id} className="syllabus-program">
              <TrackLogos tracks={tracks} size="md" />
              <div className="item-text">
                <div className="item-title">{name}</div>
                <div className="item-meta">{courses.map((course) => courseName(course, data)).join(", ")}</div>
              </div>
              <Button
                className="button button-small"
                aria-label={`${t("curriculum.archived.unarchive")}: ${name}`}
                pending={unarchive.isPending && unarchive.variables.course === courseKey(courses[0])}
                disabled={unarchive.isPending || !connected}
                onClick={() => {
                  back.current = tracks[0].id;
                  unarchive.mutate({ course: courseKey(courses[0]), archived: false });
                }}
              >
                <Icon svg={unarchiveIcon} />
                {t("curriculum.archived.unarchive")}
              </Button>
            </li>
          );
        })}
      </ul>
    </Disclosure>
  );
}
