import { useTranslation } from "react-i18next";
import type { ReviewItem, ReviewOutcome } from "../api/review";

/** RF-61: the batch Claude proposes, one row per delivery; the doubtful ones come first with their question. */
export function ReviewBatch({ items }: { items: ReviewItem[] }) {
  const { t } = useTranslation();
  return (
    <ol className="review-batch" aria-label={t("review.batch")}>
      {items.map(({ n, decision, show, why, doubt }) => (
        <li key={n} className={doubt ? "review-item review-doubt" : "review-item"}>
          <span className="review-n mono">{n}</span>
          <div className="item-text">
            <div className="review-line">
              <span className="item-title" title={show.description}>
                {show.description}
              </span>
              <span className="review-amount mono">{show.amount}</span>
            </div>
            <div className="item-meta">{[show.when, show.place].filter(Boolean).join(" · ")}</div>
            <div className="item-meta">
              {[
                decision === "accept" ? show.kind : t(`review.decisions.${decision}`),
                show.account,
                show.category,
                show.person,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
            {doubt ? <p className="review-question">{doubt}</p> : <p className="review-why">{why}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** What writing the batch did: how many saved, and each failure or warning by its number. */
export function ReviewResults({ results }: { results: ReviewOutcome[] }) {
  const { t } = useTranslation();
  const saved = results.filter((result) => result.saved).length;
  return (
    <div className="review-results" role="status">
      <span className={saved === results.length ? "chip chip-ok" : "chip chip-wait"}>
        {t("review.saved", { saved, count: results.length })}
      </span>
      <ul>
        {results.flatMap(({ n, saved, warnings, error }) => [
          ...(saved
            ? []
            : [
                <li key={`${n}-e`} className="review-failed">
                  {t("review.failed", { n, reason: error ?? "" })}
                </li>,
              ]),
          ...warnings.map((warning, i) => (
            <li key={`${n}-${i}`} className="row-warning">
              {t("review.warning", { n, warning })}
            </li>
          )),
        ])}
      </ul>
    </div>
  );
}
