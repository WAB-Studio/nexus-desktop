// The warning before submitting when some parts are empty: each counts as wrong, but in a diagnostic, where leaving one
// is how to say «I don't know». The student may submit anyway.

import i18n from "../i18n";
import { api } from "../data/client";

/** "Part c is empty", "Parts b and c are empty", or null. */
function emptyPartsWarning(parts: string[], diagnostic: boolean): string | null {
  if (parts.length === 0) return null;
  const list = new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(parts);
  return i18n.t(diagnostic ? "emptyParts.parts" : "emptyParts.wrong", { ns: "exercise", count: parts.length, list });
}

/**
 * The ids of the parts without an answer in a work.json's text: no final answer nor steps, but the `answered` ones: an image part
 * with a capture sent (`image_added`), which is its answer, one said in which nothing was understood, and those that need
 * none: void after their report, or said only to practise.
 */
function emptyWorkParts(content: string, answered: ReadonlySet<string> = new Set()): string[] {
  try {
    const parts = (JSON.parse(content || "{}") as { parts?: { id?: unknown; final?: unknown; steps?: unknown[]; takes?: number }[] }).parts;
    return Array.isArray(parts)
      ? parts.filter((p) => !String(p?.final ?? "").trim() && !p?.takes && !p?.steps?.some((step) => String(step).trim()) && !answered.has(String(p?.id))).map((p) => String(p?.id ?? "?"))
      : [];
  } catch {
    return [];
  }
}

/** What makes each work file empty: no final answer in a part, or no comment in the review. */
const EMPTY: Record<string, (content: string, answered: ReadonlySet<string>, diagnostic: boolean) => string | null> = {
  "work.json": (content, answered, diagnostic) => emptyPartsWarning(emptyWorkParts(content, answered), diagnostic),
  "review.json": (content) =>
    (JSON.parse(content || "{}") as { comments?: unknown[] }).comments?.length ? null : i18n.t("emptyParts.review", { ns: "exercise" }),
};

/** The warning for an exercise as saved now (flush the workspace first), by its work file (`screen.work`); null when nothing is empty. */
export async function emptyWorkWarning(exerciseId: string, work: string | null): Promise<string | null> {
  const empty = work ? EMPTY[work] : undefined;
  try {
    if (!empty) return null;
    // The facts as they are now: a capture sent a moment ago counts, whatever the page last loaded.
    const [file, detail] = await Promise.all([api.file(exerciseId, work!), api.exercise(exerciseId)]);
    const captured = detail.events.flatMap((e) => (e.type === "image_added" ? [e.data.part] : []));
    const voided = detail.reports.flatMap((report) => report.void ?? []);
    return empty(file.content, new Set([...captured, ...voided, ...(detail.speech?.models ?? [])]), !!detail.exercise.diagnostic);
  } catch {
    // A missing or broken file is not a reason to block closing.
  }
  return null;
}
