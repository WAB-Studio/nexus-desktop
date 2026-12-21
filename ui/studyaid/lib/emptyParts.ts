// The warning before closing when some parts are empty: an empty part is no evidence of
// mastery, so it will not count. The student may close anyway.

import i18n from "../i18n";
import { api } from "../data/client";

/** "Part c is empty", "Parts b and c are empty", or null. */
export function emptyPartsWarning(parts: string[]): string | null {
  if (parts.length === 0) return null;
  const list = new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(parts);
  return i18n.t("emptyParts.parts", { ns: "exercise", count: parts.length, list });
}

/**
 * The ids of the parts without an answer in a work.json's text: no final answer, and for an image part no capture sent
 * (`captured`, the parts with an `image_added`), since its answer is the capture, never `final`.
 */
export function emptyWorkParts(content: string, captured: ReadonlySet<string> = new Set()): string[] {
  try {
    const parts = (JSON.parse(content || "{}") as { parts?: { id?: unknown; final?: unknown }[] }).parts;
    return Array.isArray(parts)
      ? parts.filter((p) => !String(p?.final ?? "").trim() && !captured.has(String(p?.id))).map((p) => String(p?.id ?? "?"))
      : [];
  } catch {
    return [];
  }
}

/** What makes each work file empty: no final answer in a part, or no comment in the review. */
const EMPTY: Record<string, (content: string, captured: ReadonlySet<string>) => string | null> = {
  "work.json": (content, captured) => emptyPartsWarning(emptyWorkParts(content, captured)),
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
    const captured = new Set(detail.events.flatMap((e) => (e.type === "image_added" ? [e.data.part] : [])));
    return empty(file.content, captured);
  } catch {
    // A missing or broken file is not a reason to block closing.
  }
  return null;
}
