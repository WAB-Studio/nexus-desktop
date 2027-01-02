// A closed diagnostic: the right answers and why, in the place of a tutor's words.
import { useTranslation } from "react-i18next";
import type { DiagnosticResult } from "studyaid-client/api";
import { Saving } from "../../../common/Button";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { MathText } from "../../common/MathText";
import { grading, resultsSummary } from "../../lib/diagnosticResults";
import { useExercise } from "../contracts";

/** Over its questions: how many are right, once every open one has its grade. */
export function ResultsSummary({ results, error, onRetry }: { results?: DiagnosticResult[]; error: Error | null; onRetry: () => Promise<unknown> }) {
  const { t, i18n } = useTranslation("exercise");
  const { events } = useExercise().detail;
  if (!results) return error ? <LoadError message={error.message} onRetry={onRetry} /> : <Skeleton shape="lines" count={2} />;
  if (grading(results)) return <Saving>{t("results.grading")}</Saving>;
  const { right, total, partly, blank } = resultsSummary(results);
  const counts = [
    t("results.right", { right, count: total }),
    ...(partly ? [t("results.partly", { count: partly })] : []),
    ...(blank ? [t("results.blank", { count: blank })] : []),
  ];
  const last = events.findLast((event) => event.type === "exercise_closed");
  return (
    <section aria-label={t("results.ariaLabel")} className="work-results rise">
      <p className="work-results-count">{new Intl.ListFormat(i18n.language, { type: "unit" }).format(counts)}</p>
      <p className="part-hint">
        {t(last?.data.result === "abandoned" ? "results.skipped" : "diagnosticActions.finishDescription")}{" "}
        {t(results.some(({ kind }) => kind === "open") ? "results.legendOpen" : "results.legend")}
      </p>
    </section>
  );
}

const TONE = { met: "part-good", partly: "part-unsure", not_met: "part-bad", blank: "", pending: "", ungraded: "", void: "" };

/** An open answer's grade and what was asked of it. */
export function OpenResult({ result: { grade, criteria } }: { result: Extract<DiagnosticResult, { kind: "open" }> }) {
  const { t } = useTranslation("catalog");
  // It counts for nothing, which the part says.
  if (grade === "void") return null;
  return (
    <div className="part-after rise">
      {grade === "pending" ? <Saving>{t("grades.pending")}</Saving> : <p className={`part-grade ${TONE[grade]}`}>{t(`grades.${grade}`)}</p>}
      <ul className="part-hint">
        {criteria.map((criterion) => (
          <li key={criterion}>
            <MathText text={criterion} />
          </li>
        ))}
      </ul>
    </div>
  );
}
