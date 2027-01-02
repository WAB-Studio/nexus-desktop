import restoreIcon from "@fluentui/svg-icons/icons/arrow_counterclockwise_20_regular.svg?raw";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { Icon } from "../../common/Icon";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { useConfirm } from "../../common/useConfirm";
import { ActionError } from "../common/ActionError";
import { api, keys } from "../data/client";
import { useConnected } from "../data/connection";
import { CourseLogo } from "./CourseLogo";
import { useCurriculum } from "./useCurriculum";

/** The saved versions of a track's courses, or of all, newest first. Restoring one makes it a new version. */
export function Versions({ track, onClose }: { track: string | null; onClose: () => void }) {
  const { t, i18n } = useTranslation("settings");
  const queries = useQueryClient();
  const { data: curriculum } = useCurriculum();
  const trackName = (id: string) => curriculum?.tracks.find((each) => each.id === id)?.name ?? id;
  const { data, error, refetch } = useQuery({ queryKey: keys.curriculumHistory, queryFn: api.curriculumHistory });
  const restore = useMutation({
    mutationFn: api.restoreCurriculum,
    meta: { inlineError: true },
    onSuccess: () => Promise.all([keys.curriculum, keys.weekly].map((queryKey) => queries.invalidateQueries({ queryKey }))),
  });
  const confirm = useConfirm();
  const connected = useConnected();
  const versions = data?.filter((version) => track === null || version.track === track);
  return (
    <Dialog
      title={track === null ? t("curriculum.allVersions") : t("curriculum.versionsOf", { track: trackName(track) })}
      description={t("curriculum.versionsHint")}
      size="wide"
      onClose={onClose}
    >
      {confirm.dialog}
      {restore.error && (
        <ActionError>{restore.error.message}</ActionError>
      )}
      {!versions && (error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton />)}
      {versions?.length === 0 && <p className="view-message">{t("curriculum.noVersions")}</p>}
      <ul className="syllabus-versions">
        {versions?.map((version) => {
          const name = t("curriculum.version", { track: trackName(version.track), level: version.level, version: version.version });
          return (
            <li key={version.id} className="item">
              <CourseLogo track={version.track} level={version.level} />
              <div className="item-text">
                <div>{name}</div>
                <div className="item-meta">
                  {new Date(version.createdAt).toLocaleString(i18n.language)} · {version.reason}
                </div>
              </div>
              <Button
                className="button button-small button-ghost"
                aria-label={`${t("curriculum.restore.confirm")}: ${name}`}
                pending={restore.isPending && restore.variables === version.id}
                disabled={restore.isPending || !connected}
                onClick={() =>
                  confirm.ask({
                    title: t("curriculum.restore.title", { version: version.version }),
                    description: t("curriculum.restore.description", { track: trackName(version.track), level: version.level }),
                    confirm: t("curriculum.restore.confirm"),
                    onConfirm: () => restore.mutate(version.id),
                  })
                }
              >
                <Icon svg={restoreIcon} />
                {t("curriculum.restore.confirm")}
              </Button>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
