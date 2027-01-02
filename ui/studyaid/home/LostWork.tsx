import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { TABS } from "studyaid-client/views";
import { Button } from "../../common/Button";
import { Copy } from "../../common/Copy";
import { Dialog } from "../../common/Dialog";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { keys } from "../data/client";
import { openFile, unsavedError } from "../data/saves";
import { DiscardWork } from "../exercise/DiscardWork";
import { useUnsavedFiles } from "../exercise/files";
import { useFileName } from "../exercise/useFileName";
import { parseWork } from "../exercise/work/workFile";
import type { UnsavedFile } from "../platform";

/** Of an exercise that is gone. */
export const isLost = (file: UnsavedFile) => file.state === "refused" && unsavedError(file)?.status === 404;

/** What the student wrote in an exercise that is gone, which the server takes no more: nowhere else shows it. */
export const LostWork = () =>
  useUnsavedFiles()
    .filter(isLost)
    .map((file) => <Lost key={`${file.exerciseId}/${file.path}`} file={file} />);

function Lost({ file }: { file: UnsavedFile }) {
  const { exerciseId, path } = file;
  const { t } = useTranslation();
  const name = useFileName()(path);
  const [open, setOpen] = useState(false);
  return (
    <section className="panel home-lost rise">
      <p>{t("studyaid.view.lost.line", { file: name })}</p>
      {/* A drawing's text says nothing to whoever drew it. */}
      {path !== TABS.canvas.file && (
        <Button className="button button-small" onClick={() => setOpen(true)}>
          {t("studyaid.view.lost.open")}
        </Button>
      )}
      <DiscardWork file={file} name={name} />
      {open && <Written exerciseId={exerciseId} path={path} name={name} onClose={() => setOpen(false)} />}
    </section>
  );
}

function Written({ exerciseId, path, name, onClose }: { exerciseId: string; path: string; name: string; onClose: () => void }) {
  const { data, error, refetch } = useQuery({
    queryKey: [...keys.file(exerciseId, path), "lost"],
    queryFn: async () => written(path, (await openFile({ exerciseId, path })).content ?? ""),
    gcTime: 0,
  });
  return (
    <Dialog title={name} size="wide" onClose={onClose} actions={data && <Copy text={data} />}>
      {data !== undefined ? <pre className="home-lost-text">{data}</pre> : error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton shape="lines" />}
    </Dialog>
  );
}

/** Of the work's file, the student's answers. */
function written(path: string, content: string) {
  if (path !== TABS.work.file) return content;
  try {
    return parseWork(JSON.parse(content))
      .parts.flatMap(({ steps, final }) => [...steps, final])
      .filter((text) => text.trim())
      .join("\n\n");
  } catch {
    return content;
  }
}
