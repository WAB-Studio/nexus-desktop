import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { useAction } from "../../common/useAction";
import { useConfirm } from "../../common/useConfirm";
import { ActionError } from "../common/ActionError";
import { resolveFile } from "../data/saves";
import type { UnsavedFile } from "../platform";
import { fileQuery } from "./files";

/** Forgets work the server refused, once the student says so: whoever shows the file reads the server's again. */
export function DiscardWork({ file: { exerciseId, path }, name, onDone }: { file: UnsavedFile; name: string; onDone?: () => void }) {
  const { t } = useTranslation();
  const queries = useQueryClient();
  const { ask, dialog } = useConfirm();
  const discard = useAction(async () => {
    const { queryKey } = fileQuery(exerciseId, path);
    // Without a version first, or an editor would take the server's text for the one it already has.
    queries.setQueryData(queryKey, await resolveFile({ exerciseId, path }, "theirs"));
    void queries.invalidateQueries({ queryKey, exact: true });
    onDone?.();
  });
  return (
    <>
      {dialog}
      <Button
        className="button button-small button-ghost"
        pending={discard.pending}
        onClick={() =>
          ask({
            title: t("studyaid.view.lost.ask", { file: name }),
            description: t("studyaid.view.lost.final"),
            confirm: t("studyaid.view.lost.discard"),
            onConfirm: () => void discard.run(),
          })
        }
      >
        {t("studyaid.view.lost.discard")}
      </Button>
      {discard.error !== null && <ActionError>{(discard.error as Error).message}</ActionError>}
    </>
  );
}
