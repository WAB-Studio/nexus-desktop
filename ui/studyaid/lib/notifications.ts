// What each of the server's news does on screen: its toast and its sound. Two exhaustive catalogs: a new type does not
// compile until it has its entry; `null` keeps it quiet, and the panel on the home still lists it.

import type { AppNotification, NotificationType } from "studyaid-client/api";
import i18n from "../i18n";
import { designerLink } from "./roadmap";
import type { Sound } from "./sounds";

export interface ToastSpec {
  tone: "success" | "error" | "info";
  title: (n: AppNotification) => string;
  /** Where the toast's button goes. */
  link?: (n: AppNotification) => { label: string; to: string } | null;
  /** Already on this screen: the screen itself shows it, so no toast. */
  shownOn?: (n: AppNotification) => string | null;
}

export const firstLine = (text = "") => text.trim().split("\n")[0] ?? "";
const tr = (key: string, params?: Record<string, unknown>) => i18n.t(key, { ns: "settings", ...params });
/** "Code reviewed", "Diagram reviewed": the sentence of the review `task`; the server's noun only for an unknown task. */
export const reviewed = ({ task, noun }: AppNotification) => {
  const fallback = noun ? tr("notifications.nounReviewed", { noun }) : tr("notifications.workReviewed");
  return task ? i18n.t(`reviews.${task}.reviewed`, { ns: "catalog", defaultValue: fallback }) : fallback;
};
const exercise = (n: AppNotification) => (n.exerciseId ? `/exercises/${n.exerciseId}` : null);
const openExercise = (n: AppNotification) => (n.exerciseId ? { label: tr("notifications.open"), to: `/exercises/${n.exerciseId}` } : null);

export const TOASTS: Record<NotificationType, ToastSpec | null> = {
  work_reviewed: { tone: "success", title: reviewed, link: openExercise, shownOn: exercise },
  exercise_generated: { tone: "success", title: (n) => tr("notifications.exerciseReady", { title: n.title ?? n.exerciseId }), link: openExercise },
  generation_failed: { tone: "error", title: (n) => tr("notifications.generationFailed", { reason: firstLine(n.text) }) },
  syllabus_proposal: { tone: "info", title: () => tr("notifications.syllabusChange"), link: () => ({ label: tr("notifications.review"), to: designerLink() }), shownOn: () => "/roadmap" },
  task_failed: { tone: "error", title: (n) => tr("notifications.taskFailed", { reason: firstLine(n.text) }), link: openExercise },
  /** Debug mode only (the server sends it with STUDYAID_DEBUG). */
  error_logged: { tone: "error", title: (n) => firstLine(n.text) || tr("notifications.serverError") },
  // Quiet: the panel and the generation card show them.
  memory_updated: null,
  data_committed: null,
  generation_started: null,
  generation_updated: null,
  manual_writing: null,
  manual_written: null,
  manual_failed: null,
  language_changed: null,
};

/** What sounds: something that finished while the student looks elsewhere. */
export const NOTIFICATION_SOUNDS: Record<NotificationType, Sound | null> = {
  exercise_generated: "ready",
  syllabus_proposal: "proposal",
  work_reviewed: "review",
  generation_failed: "error",
  task_failed: "error",
  // Quiet: steps along the way, or what the student did themselves.
  generation_started: null,
  generation_updated: null,
  manual_writing: null,
  manual_written: null,
  manual_failed: null,
  memory_updated: null,
  data_committed: null,
  language_changed: null,
  /** Debug mode only. */
  error_logged: null,
};
