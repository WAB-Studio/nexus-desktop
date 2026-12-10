// RF-49: the bar's WordBook review. Types mirror `modules::wordbook::review`.
import { invoke } from "@tauri-apps/api/core";

export type Grade = "again" | "hard" | "good" | "easy";
export const GRADES: Grade[] = ["again", "hard", "good", "easy"];

export interface DueWord {
  word: string;
  translation: string | null;
  /** The sentence the person read it in, with its translation. */
  sentence: { text: string; translation: string | null } | null;
}

/** A due word, now and then; `null` most times (the core paces it, and it is off or nothing is due). */
export const barReview = () => invoke<DueWord | null>("bar_review");

/** Through the outbox: the same `id` on a retry never grades twice. */
export const gradeReview = (id: string, word: string, grade: Grade) =>
  invoke<void>("grade_review", { id, word, grade });
