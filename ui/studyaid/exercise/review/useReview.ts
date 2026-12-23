// The review of a change or a screen (review.json): comments on a line of a file or on an element of the screen, each with
// its severity, and a summary. It is graded when it is submitted, as one part; which of the issues planted in it the
// student found is never said, nor how many there are.
import { useCallback } from "react";
import type { ReviewFile } from "studyaid-client/api";
import { MAIN_PART } from "studyaid-client/exercise";
import { useKept } from "../../../common/kept";
import { parseReview, type Comment } from "../../lib/review";
import { locked } from "../../lib/submission";
import { useExercise } from "../contracts";
import { useJsonFile } from "../files";

export const REVIEW_FILE = "review.json";

/** What a comment says. */
export type Remark = Pick<Comment, "severity" | "body">;
export const BLANK: Remark = { severity: "suggestion", body: "" };

/** What a comment is on. */
export type Place = { file: string; line: number } | { element: string };
export const placeName = (place: Place) => ("file" in place ? `${place.file}:${place.line}` : place.element);

export type Review = ReturnType<typeof useReview>;

export function useReview() {
  const { detail, closed } = useExercise();
  const { value, update, error, invalid, refetch } = useJsonFile(REVIEW_FILE, parseReview);
  /** What is being written and is not in the review: new comments by their place, and changes to one by what it is. */
  const [kept, keep] = useKept<Record<string, Remark>>(`studyaid.review.${detail.exercise.id}`);
  const drafts = kept ?? {};
  /** `null`: it is done with. */
  const setDraft = (key: string, remark: Remark | null) => {
    const { [key]: _, ...rest } = drafts;
    keep(remark ? { ...rest, [key]: remark } : rest);
  };
  const change = useCallback(
    (next: (comments: Comment[]) => Comment[]) => update((review) => ({ ...review, comments: next(review.comments) })),
    [update],
  );
  return {
    review: value as ReviewFile | undefined,
    comments: value?.comments ?? [],
    readOnly: closed || locked(detail.submission, MAIN_PART) || !value,
    error: error?.message ?? invalid,
    refetch: error ? refetch : undefined,
    add: (place: Place, remark: Remark) => change((comments) => [...comments, { ...place, ...remark }]),
    edit: (comment: Comment, remark: Remark) => change((comments) => comments.map((one) => (one === comment ? { ...one, ...remark } : one))),
    remove: (comment: Comment) => change((comments) => comments.filter((one) => one !== comment)),
    summarize: (summary: string) => update((review) => ({ ...review, summary })),
    drafts,
    setDraft,
  };
}
