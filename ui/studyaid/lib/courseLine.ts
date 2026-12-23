// A course's line on the home, under its percentage mastered: the topics done, then the topics in practice (worked on,
// not done yet) and apart the topics the diagnostic placed. Each part takes its plural from its own count: «0/5 temas ·
// 1 ubicado», never «1 ubicados». The percentage is mastery only; the topics in practice show the work that exists
// without inflating it. The bar's label says it all in one sentence, number and percentage included.

import type { CourseView } from "studyaid-client/api";

type T = (key: string, options: Record<string, unknown>) => string;

/** The course's line and its progress bar's label (namespace `home`). */
export function courseLine(t: T, c: CourseView, percent: string): { text: string; bar: string } {
  const counts = { level: c.level, percent, done: c.done - c.placed, count: c.total };
  const practice = c.inPractice ? [t("courses.inPractice", { count: c.inPractice })] : [];
  const placed = (key: string) => (c.placed ? [t(key, { count: c.placed })] : []);
  const text = t("courses.topics", counts);
  const bar = t(c.placed ? "courses.barLabelPlaced" : "courses.barLabel", { ...counts, name: c.name });
  return { text: [text, ...practice, ...placed("placed.count")].join(" · "), bar: [bar, ...practice, ...placed("placed.barLabel")].join(", ") };
}

/** A topic not done yet, how far it got in words («Escalado: practicado hasta profundidad 2 de 3»), never a percentage: the label of its bars. */
export const practicedLine = (t: T, p: CourseView["practiced"][number]): string => t("courses.practicedTo", { name: p.name, reached: p.reached, depth: p.depth });
