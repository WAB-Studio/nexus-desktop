// The PR tab: what the change says of itself, its files with the student's comments under their lines, and the files around
// it that its author left to read.
import lockIcon from "@fluentui/svg-icons/icons/lock_closed_16_regular.svg?raw";
import fileIcon from "@fluentui/svg-icons/icons/document_code_16_regular.svg?raw";
import { useQuery } from "@tanstack/react-query";
import { useMemo, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { TABS } from "studyaid-client/views";
import { CodeEditor } from "../../../common/code/CodeEditor";
import { Disclosure } from "../../../common/Disclosure";
import { Icon } from "../../../common/Icon";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { api, keys } from "../../data/client";
import { parseDiff, patchStat } from "../../lib/patch";
import { useExercise } from "../contracts";
import { useFile } from "../files";
import { Quotable } from "../Quotable";
import { DiffStat, FileDiff } from "./FileDiff";
import { ReviewPage } from "./ReviewPage";
import { useAskCode } from "./useAskCode";
import { useReview } from "./useReview";

const DIFF_FILE = "diff.patch";
const CONTEXT_FOLDER = "context/";

export default function PrTab() {
  const { t } = useTranslation(["exercise", "catalog"]);
  const review = useReview();
  const description = useFile(TABS.pr.file!);
  const patch = useFile(DIFF_FILE);
  const files = useMemo(() => parseDiff(patch.text ?? ""), [patch.text]);
  const error = description.error ?? patch.error;
  const total = files.map(patchStat).reduce((sum, { add, del }) => ({ add: sum.add + add, del: sum.del + del }), { add: 0, del: 0 });
  return (
    <ReviewPage review={review} empty={t("pr.empty")}>
      {error ? (
        <LoadError message={error.message} onRetry={() => Promise.all([description.refetch(), patch.refetch()])} />
      ) : description.text === undefined || patch.text === undefined ? (
        <Skeleton shape="lines" />
      ) : (
        <>
          <Quotable label={t("uiLabels.pr", { ns: "catalog" })}>
            <section aria-label={t("pr.description")} className="panel review-description">
              <h2>{t("pr.description")}</h2>
              <StudyMarkdown text={description.text} />
            </section>
          </Quotable>
          {files.length === 0 ? (
            <p className="view-message">{t("pr.emptyDiff")}</p>
          ) : (
            <section className="review-files">
              <div className="review-files-head">
                <h2>{t("pr.filesChanged", { count: files.length })}</h2>
                <DiffStat {...total} />
              </div>
              {!review.readOnly && <p className="review-hint">{t("pr.hint")}</p>}
              {files.map((file) => (
                <FileDiff key={file.path} file={file} review={review} />
              ))}
            </section>
          )}
        </>
      )}
      <ContextFiles />
    </ReviewPage>
  );
}

function ContextFiles() {
  const { t } = useTranslation("exercise");
  const { id } = useExercise().detail.exercise;
  const { data } = useQuery({ queryKey: keys.tree(id), queryFn: () => api.tree(id) });
  const paths = (data ?? []).flatMap(({ type, path }) => (type === "file" && path.startsWith(CONTEXT_FOLDER) ? [path] : []));
  if (!paths.length) return null;
  return (
    <section aria-label={t("pr.contextFiles")} className="review-files">
      <h2>{t("pr.context")}</h2>
      {paths.map((path) => (
        <Disclosure
          key={path}
          lazy
          className="code-file"
          summaryClassName="code-file-head"
          summary={
            <>
              <Icon svg={fileIcon} small />
              <span className="code-file-path mono">{path.slice(CONTEXT_FOLDER.length)}</span>
              <span className="chip chip-outline severity code-file-end">
                <Icon svg={lockIcon} small />
                {t("pr.readOnly")}
              </span>
            </>
          }
        >
          <ContextFile path={path} />
        </Disclosure>
      ))}
    </section>
  );
}

/** Read when it is opened. */
function ContextFile({ path }: { path: string }) {
  const { t } = useTranslation("exercise");
  const { text: written, error, refetch } = useFile(path);
  const text = written?.replace(/\n$/, "");
  const onSelection = useAskCode();
  const name = path.slice(CONTEXT_FOLDER.length);
  const files = useMemo(() => [{ path: name, text: text ?? "", readOnly: true }], [name, text]);
  if (error) return <LoadError message={error.message} onRetry={refetch} />;
  if (text === undefined) return <Skeleton shape="lines" />;
  return (
    <div className="context-code" style={{ "--lines": text.split("\n").length } as CSSProperties}>
      <CodeEditor label={name} hint={t("pr.readOnly")} files={files} path={name} onSelection={onSelection} />
    </div>
  );
}
