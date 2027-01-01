import type { TFunction } from "i18next";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { YearFacts } from "studyaid-client/api";
import { Button } from "../../common/Button";
import { keep } from "../../common/kept";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { useMedia } from "../../common/useMedia";
import { Capybara } from "../capybara/Capybara";
import { formatMinutes, shortDate } from "../lib/time";
import { useYear, YEAR_OPENED } from "./useYear";
import "./year.css";

/** What the student did in the year, a fact at each stop of the river. */
export default function YearPage() {
  const { t } = useTranslation("translation", { keyPrefix: "studyaid.view.year" });
  const { year, data, error, refetch } = useYear();
  useEffect(() => keep(YEAR_OPENED, year), [year]);
  if (data?.facts) return <River year={year} facts={data.facts} />;
  return (
    <div className="view">
      <div className="view-header">
        <h1>{t("title", { year })}</h1>
      </div>
      {data ? <p className="view-message">{t("little")}</p> : error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton shape="cards" count={1} />}
    </div>
  );
}

interface Stop {
  title: string;
  lines?: string[];
}

/** From three to seven: what there is too little of is not told. */
function stopsOf(t: TFunction<"translation", "studyaid.view.year">, year: number, facts: YearFacts): Stop[] {
  const { exercises, minutes, topics, courses, busiestWeek: week, mostWorked: worked } = facts;
  const weeks = week && new Date(`${week.start}T00:00`);
  const last = weeks && new Date(weeks.getFullYear(), weeks.getMonth(), weeks.getDate() + 6);
  return [
    { title: t("title", { year }) },
    { title: t("exercises", { count: exercises }), lines: minutes === null ? [] : [t("minutes", { time: formatMinutes(minutes) })] },
    ...(topics === null ? [] : [{ title: t("topics", { count: topics }) }]),
    ...(courses === null ? [] : [{ title: t("courses", { count: courses.length }), lines: courses }]),
    ...(week && last ? [{ title: t("week"), lines: [`${shortDate(week.start)} – ${shortDate(dayOf(last))}`, formatMinutes(week.minutes)] }] : []),
    ...(worked ? [{ title: t("worked"), lines: [worked.topic, t("exercises", { count: worked.exercises })] }] : []),
    { title: String(year + 1) },
  ];
}

const dayOf = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");

function River({ year, facts }: { year: number; facts: YearFacts }) {
  const { t } = useTranslation("translation", { keyPrefix: "studyaid.view.year" });
  const wide = useMedia("(min-width: 800px)");
  const stops = stopsOf(t, year, facts);
  /** Where it is, and the way it goes there: down the river, or at once. */
  const [{ at, from }, setPlace] = useState<{ at: number; from?: string }>({ at: 0 });
  const title = useRef<HTMLHeadingElement>(null);
  const go = (to: number) => {
    setPlace({ at: to, from: to > at ? `go${to}` : `rest${to + 1}` });
    title.current!.focus();
  };
  const { title: says, lines = [] } = stops[at];
  return (
    <div className="year">
      <div className="year-says">
        <h1 ref={title} tabIndex={-1} key={at} className="rise">
          {says}
        </h1>
        {lines.map((line) => (
          <p key={line} className="rise">
            {line}
          </p>
        ))}
      </div>
      <Capybara scene="year" of={{ stops: stops.length, wide }} phase={`rest${at + 1}`} from={from} label="" />
      <div className="year-ways">
        <Button className="button" disabled={at === 0} onClick={() => go(at - 1)}>
          {t("back")}
        </Button>
        {at < stops.length - 1 ? (
          <Button className="button button-primary" onClick={() => go(at + 1)}>
            {t("next")}
          </Button>
        ) : (
          <Link className="button button-primary" to="/">
            {t("home")}
          </Link>
        )}
      </div>
    </div>
  );
}
