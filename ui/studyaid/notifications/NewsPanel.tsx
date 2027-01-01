import type { TFunction } from "i18next";
import { useId, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { AppNotification, NotificationType } from "studyaid-client/api";
import { Capybara } from "../capybara/Capybara";
import { useUnseen } from "../capybara/useUnseen";
import { StudyMarkdown } from "../common/StudyMarkdown";
import { useExercises } from "../home/useExercises";
import { useLink, useNews } from "../data/live";
import { firstLine, reviewed } from "../lib/notifications";
import { timeAgo } from "../lib/time";
import { useNow } from "../lib/useNow";
import "./news.css";

/** Each one's color, on its dot and its label; `null`, never listed. */
const TONES: Record<NotificationType, string | null> = {
  work_reviewed: "text-muted",
  memory_updated: "success",
  generation_started: "warning",
  exercise_generated: "success",
  generation_failed: "danger",
  syllabus_proposal: "success",
  task_failed: "danger",
  manual_writing: "warning",
  manual_written: "success",
  manual_failed: "danger",
  art_drawn: "success",
  art_failed: "danger",
  generation_updated: null,
  error_logged: null,
  language_changed: null,
};

/** A text with its `<link>` drawn. By hand: `Trans` reads that name as HTML's own, which holds nothing. */
function linked(text: string, to: string) {
  const [before, name, after] = text.split(/<\/?link>/);
  return (
    <>
      {before}
      <Link to={to}>{name}</Link>
      {after}
    </>
  );
}

/** The ones that say it all in a sentence, with the way to what they name; the others show their text. */
function sentence(t: TFunction, news: AppNotification): ReactNode {
  const { type, track, level, exerciseId } = news;
  const course = news.title || `${track} ${level}`;
  const reason = firstLine(news.text);
  if (type === "manual_writing") return t("notifications.manualWriting", { course });
  if (type === "manual_failed") {
    // What the writer answered wrong comes as JSON, which says nothing to the student.
    const readable = reason && !/^[[{]/.test(reason);
    return t("notifications.manualFailed", { course, reason: readable ? reason : t("studyaid.view.manualAgain", { ns: "translation" }) });
  }
  if (type === "generation_failed") return t("notifications.generationFailed", { reason });
  if (type === "generation_started") return track ? t("notifications.generatingTrack", { track }) : t("notifications.generatingNext");
  if (type === "manual_written") return linked(t("notifications.manualReadyLink", { course, count: news.count }), `/manual/${track}/${level}`);
  if (type === "exercise_generated")
    return linked(t("notifications.exerciseReadyLink", { title: news.title ?? exerciseId }), `/exercises/${exerciseId}`);
  if (type === "art_drawn") return <Link to={`/me?art=${news.slot}`}>{t(`notifications.artDrawn.${news.slot}`)}</Link>;
  return null;
}

/** Only the newest line of each course's manual: it is written, or failed, or still being written. */
function listed(items: AppNotification[]) {
  const manuals = new Set<string>();
  return items.filter(({ type, track, level }) => {
    if (!TONES[type]) return false;
    if (!type.startsWith("manual_")) return true;
    const course = `${track}/${level}`;
    return !manuals.has(course) && manuals.add(course);
  });
}

/** What happened lately with no one asking, the newest first; nothing while there is nothing. */
export function NewsPanel() {
  const { t } = useTranslation("settings");
  const id = useId();
  const items = listed(useNews().items);
  const empty = items.length === 0;
  const { state, news } = useLink();
  const live = state === "up" && news !== false;
  // The newest proposal, by when: the server counts its news from 1 again.
  const proposal = items.find(({ type }) => type === "syllabus_proposal")?.ts;
  const brought = useUnseen("courier", useMemo(() => (empty ? undefined : proposal ? [proposal] : []), [empty, proposal]));
  // Its line may be drawn again, after a reconnection.
  const [left, setLeft] = useState(false);
  // «5 min ago» goes on by itself.
  useNow(items.length > 0, 30_000);
  if (empty) return null;
  return (
    <section className="panel" aria-labelledby={id}>
      <div className="panel-header">
        <h2 id={id}>{t("notifications.title")}</h2>
        <span className="news-link" data-live={live || undefined}>
          {t(live ? "notifications.live" : "notifications.reconnecting")}
        </span>
      </div>
      <ul className="news rise-list">
        {items.map((news) => (
          <News key={`${news.id} ${news.ts}`} news={news} bird={brought.includes(news.ts) && <Capybara scene="courier" priority={-1} waiting="nothing" seen={left} onEnd={() => setLeft(true)} label="" />} />
        ))}
      </ul>
    </section>
  );
}

/** `$…$` with something in it, neither a price nor two shell variables: outside its exercise nothing says if it writes maths. */
const MATH = /\$(?!\d)[^$\n]+?(?<!\s)\$(?!\d)/;

/** `bird`: it brought it now. */
function News({ news, bird }: { news: AppNotification; bird: ReactNode }) {
  const { t } = useTranslation("settings");
  const { type, ts, exerciseId, track, text } = news;
  const said = sentence(t, news);
  const { data: exercises } = useExercises();
  return (
    <li style={{ "--tone": `var(--color-${TONES[type]})` } as CSSProperties}>
      <div className="news-head">
        {bird}
        <span className="news-label">{type === "work_reviewed" ? reviewed(news) : t(`notifications.label.${type}`)}</span>
        {!said && exerciseId && (
          <Link to={`/exercises/${exerciseId}`} className="news-exercise">
            {exercises && ([...exercises.open, ...exercises.closed].find(({ id }) => id === exerciseId)?.title ?? exerciseId)}
          </Link>
        )}
        {!said && !exerciseId && track && <span className="news-time">{track}</span>}
        <time dateTime={ts} className="news-time news-when">
          {timeAgo(ts)}
        </time>
      </div>
      {said && <p className="news-text">{said}</p>}
      {text && type !== "generation_failed" && type !== "manual_failed" && <StudyMarkdown math={MATH.test(text)} className="news-text news-more" text={text} />}
    </li>
  );
}
