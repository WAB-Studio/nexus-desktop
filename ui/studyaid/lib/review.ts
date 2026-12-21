import type { ReviewFile, Severity } from "studyaid-client/api";
import { SEVERITIES } from "studyaid-client/exercise";

export type Comment = ReviewFile["comments"][number];

/**
 * review.json as saved, keeping the comments with an anchor: a file and line, or an element.
 * What a newer server writes in it and this code does not know is kept: the whole file is saved back.
 */
export function parseReview(raw: unknown): ReviewFile {
  const r = (raw ?? {}) as { comments?: unknown; summary?: unknown };
  const comments = Array.isArray(r.comments) ? (r.comments as Record<string, unknown>[]) : [];
  return {
    ...r,
    comments: comments.flatMap((c): Comment[] => {
      const remark = {
        severity: (SEVERITIES as readonly unknown[]).includes(c?.severity) ? (c.severity as Severity) : "suggestion",
        body: typeof c?.body === "string" ? c.body : "",
      };
      const anchored = (typeof c?.file === "string" && Number.isInteger(c.line)) || (typeof c?.element === "string" && c.element);
      return anchored ? [{ ...c, ...remark } as Comment] : [];
    }),
    summary: typeof r.summary === "string" ? r.summary : "",
  };
}
