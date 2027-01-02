import deleteIcon from "@fluentui/svg-icons/icons/delete_16_regular.svg?raw";
import { useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { LoadError } from "../../../common/LoadError";
import { MarkdownField } from "../../common/MarkdownField";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { useExercise } from "../contracts";
import "./review.css";
import { SeverityChip, SeverityLegend } from "./Severity";
import { placeName, type Review } from "./useReview";

/** What is reviewed (its children), then every comment and the summary. */
export function ReviewPage({ review, empty, children }: { review: Review; empty: string; children: ReactNode }) {
  const { t } = useTranslation("exercise");
  const { id } = useExercise().detail.exercise;
  const { readOnly, review: file } = review;
  return (
    <div className="review">
      {review.error && <LoadError message={review.error} onRetry={review.refetch} />}
      {children}
      {file && (
        <>
          {!readOnly && <SeverityLegend />}
          <CommentList review={review} empty={empty} />
          <section aria-label={t("review.summary")} className="review-part">
            <h2>{t("review.summaryLabel")}</h2>
            {readOnly ? (
              <StudyMarkdown text={file.summary.trim() || "—"} className="review-summary" />
            ) : (
              <MarkdownField
                place={`review/${id}`}
                label={t("review.summaryLabel")}
                placeholder={t("review.summaryPlaceholder")}
                value={file.summary}
                onChange={review.summarize}
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}

function CommentList({ review, empty }: { review: Review; empty: string }) {
  const { t } = useTranslation("exercise");
  const { comments } = review;
  const list = useRef<HTMLElement>(null);
  return (
    <section ref={list} tabIndex={-1} aria-label={t("review.yourComments")} className="review-part">
      <h2>{t("review.yourCommentsCount", { count: comments.length })}</h2>
      {comments.length === 0 ? (
        <p className="view-message">{empty}</p>
      ) : (
        <ul className="review-comments">
          {comments.map((comment, index) => {
            const name =
              "file" in comment
                ? t("review.deleteOnLine", { path: comment.file, line: comment.line })
                : t("review.deleteOn", { element: comment.element });
            return (
              <li key={index}>
                <span className="comment-name">
                  <SeverityChip severity={comment.severity} />
                  <span className="comment-place mono">{placeName(comment)}</span>
                </span>
                {!review.readOnly && (
                  <Button
                    className="button button-small button-icon button-ghost"
                    aria-label={name}
                    title={name}
                    onClick={() => {
                      // This button goes with its comment.
                      list.current!.focus();
                      review.remove(comment);
                    }}
                  >
                    <Icon svg={deleteIcon} small />
                  </Button>
                )}
                <StudyMarkdown text={comment.body} className="comment-body" />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
