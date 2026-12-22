import fileIcon from "@fluentui/svg-icons/icons/document_code_16_regular.svg?raw";
import commentIcon from "@fluentui/svg-icons/icons/comment_16_regular.svg?raw";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { CodeEditor } from "../../../common/code/CodeEditor";
import { Disclosure } from "../../../common/Disclosure";
import { Icon } from "../../../common/Icon";
import { patchStat, type DiffFile } from "../../lib/patch";
import { NewComment, SavedComment } from "./Comment";
import { diffText } from "./diffText";
import { BLANK, placeName, type Review } from "./useReview";
import { useAskCode } from "./useAskCode";

const SQUARES = 5;

/** What a change adds and removes: its lines and, as code hosts show it, its share in five squares. */
export function DiffStat({ add, del }: { add: number; del: number }) {
  const total = add + del;
  // Each side that changed has one at least.
  const added = total && Math.min(del ? SQUARES - 1 : SQUARES, Math.max(add ? 1 : 0, Math.round((add / total) * SQUARES)));
  return (
    <span className="diff-stat mono">
      <span className="diff-added">+{add}</span>
      <span className="diff-removed">−{del}</span>
      <span className="diff-squares" aria-hidden>
        {Array.from({ length: SQUARES }, (_, index) => (
          <span key={index} data-mark={!total ? undefined : index < added ? "added" : "removed"} />
        ))}
      </span>
    </span>
  );
}

/** A file of the change, with the comments under their lines: a line's number, or Enter on it, starts one. */
export function FileDiff({ file, review }: { file: DiffFile; review: Review }) {
  const { t } = useTranslation("exercise");
  const { path } = file;
  const { readOnly, drafts, setDraft } = review;
  const diff = useMemo(() => diffText(file), [file]);
  const files = useMemo(() => [diff.file], [diff]);
  const onSelection = useAskCode();
  const comments = review.comments.flatMap((comment) => ("file" in comment && comment.file === path ? [comment] : []));
  const lines = new Set(comments.map(({ line }) => line));
  const drafting = readOnly ? [] : Object.keys(drafts).flatMap((key) => (key.startsWith(`${path}:`) ? [Number(key.slice(path.length + 1))] : []));
  const under = [
    ...[...lines].map((line) => ({ line, key: `comments ${line}` })),
    ...drafting.filter(Number.isInteger).map((line) => ({ line, key: `draft ${line}` })),
  ].flatMap(({ line, key }) => {
    const row = diff.rowOf(line);
    if (!row) return [];
    const code = diff.codeAt(row);
    const content = key.startsWith("draft") ? (
      <NewComment review={review} place={{ file: path, line }} code={code} />
    ) : (
      comments.flatMap((comment, index) => (comment.line === line ? [<SavedComment key={index} review={review} comment={comment} code={code} />] : []))
    );
    return [{ key, line: row, content }];
  });
  const start = (row: number) => {
    const key = placeName({ file: path, line: diff.newAt(row)! });
    const draft = drafts[key];
    if (!draft) setDraft(key, BLANK);
    // The same line again closes it, unless something is written.
    else if (!draft.body.trim()) setDraft(key, null);
  };
  return (
    <section aria-label={path} className="code-file">
      <Disclosure
        open
        summaryClassName="code-file-head"
        summary={
          <>
            <Icon svg={fileIcon} small />
            <span className="code-file-path mono">{path}</span>
            {comments.length > 0 && (
              <span className="chip chip-accent severity" role="img" aria-label={t("pr.fileComments", { count: comments.length })}>
                <Icon svg={commentIcon} small /> {comments.length}
              </span>
            )}
            <DiffStat {...patchStat(file)} />
          </>
        }
      >
        {file.hunks.length > 0 && (
          <CodeEditor
            grow
            label={path}
            hint={t(readOnly ? "pr.readOnly" : "pr.hint")}
            files={files}
            path={path}
            onSelection={onSelection}
            notes={{ under, add: readOnly ? undefined : { label: t("review.commentButton"), can: (row) => diff.newAt(row) !== null, run: start } }}
          />
        )}
      </Disclosure>
    </section>
  );
}
