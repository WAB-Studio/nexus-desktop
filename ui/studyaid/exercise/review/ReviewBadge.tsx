import { useMemo } from "react";
import { parseReview } from "../../lib/review";
import { useFile } from "../files";
import { REVIEW_FILE } from "./useReview";

/** How many comments the review has, beside its tab's name. */
export function ReviewBadge() {
  const { text } = useFile(REVIEW_FILE);
  const count = useMemo(() => {
    try {
      return text?.trim() ? parseReview(JSON.parse(text)).comments.length : 0;
    } catch {
      return 0;
    }
  }, [text]);
  return count > 0 && <span className="chip chip-neutral">{count}</span>;
}
