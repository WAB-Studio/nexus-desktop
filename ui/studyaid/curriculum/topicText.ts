import type { CurriculumProgress, TopicExercise } from "studyaid-client/api";
import i18n from "../i18n";

export type Progress = CurriculumProgress["topics"];

export const exerciseDate = ({ date }: TopicExercise) =>
  new Date(date).toLocaleDateString(i18n.language, { day: "numeric", month: "short", year: "numeric" });
