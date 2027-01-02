import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { TABS } from "studyaid-client/views";
import { ActionButton } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { useAction } from "../../common/useAction";
import { ActionError } from "../common/ActionError";
import { TextDiff } from "../common/Diff";
import { keys } from "../data/client";
import { fileConflict } from "../data/saves";
import type { UnsavedFile } from "../platform";

/** The file was saved here and on another computer, each over the same text: the student keeps one, having seen how they
 * differ. */
export function ConflictDialog(props: {
  file: UnsavedFile;
  name: string;
  onKeep: (keep: "mine" | "theirs") => Promise<void>;
  onClose: () => void;
}) {
  const { exerciseId, path } = props.file;
  const { t } = useTranslation("exercise");
  const { run, error } = useAction(props.onKeep);
  // A drawing's text says nothing to whoever drew it.
  const legible = path !== TABS.canvas.file;
  const sides = useQuery({
    queryKey: [...keys.file(exerciseId, path), "conflict"],
    queryFn: () => fileConflict({ exerciseId, path }),
    enabled: legible,
    gcTime: 0,
  });
  return (
    <Dialog
      title={t("saves.which", { file: props.name })}
      description={t(legible ? "saves.legend" : "saves.lost")}
      size="wide"
      onClose={props.onClose}
      actions={
        <>
          <ActionButton className="button" action={() => run("theirs")}>
            {t("saves.theirs")}
          </ActionButton>
          <ActionButton className="button button-primary" action={() => run("mine")}>
            {t("saves.mine")}
          </ActionButton>
        </>
      }
    >
      {legible &&
        (sides.data ? (
          <TextDiff before={sides.data.theirs} after={sides.data.mine} />
        ) : sides.error ? (
          <LoadError message={sides.error.message} onRetry={sides.refetch} />
        ) : (
          <Skeleton shape="lines" />
        ))}
      {error !== null && (
        <ActionError>{(error as Error).message}</ActionError>
      )}
    </Dialog>
  );
}
