import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { Track } from "studyaid-client/api";
import { Button } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { ActionError } from "../common/ActionError";
import { api, keys } from "../data/client";
import type { TrackInfo } from "../lib/syllabus";
import { CourseLogo } from "./CourseLogo";

/** Puts a track in course in the place of the one chosen, which pauses. */
export function SwapDialog({ incoming, inCourse, onClose }: { incoming: Track; inCourse: TrackInfo[]; onClose: () => void }) {
  const { t } = useTranslation("settings");
  const queries = useQueryClient();
  const swap = useMutation({
    mutationFn: (out: string) => api.swapFocus(out, incoming.id),
    meta: { inlineError: true },
    onSuccess: (next) => {
      queries.setQueryData(keys.focus, next);
      void queries.invalidateQueries({ queryKey: keys.weekly });
      onClose();
    },
  });
  return (
    <Dialog title={t("curriculum.swap.title", { name: incoming.name })} description={t("curriculum.swap.description")} onClose={onClose}>
      <ul className="syllabus-swap">
        {inCourse.map(({ track, shown }) => (
          <li key={track.id}>
            <Button className="button button-ghost" pending={swap.isPending && swap.variables === track.id} disabled={swap.isPending} onClick={() => swap.mutate(track.id)}>
              <CourseLogo track={track.id} level={shown?.level} size="md" />
              {track.name}
            </Button>
          </li>
        ))}
      </ul>
      {swap.error && (
        <ActionError>{swap.error.message}</ActionError>
      )}
    </Dialog>
  );
}
