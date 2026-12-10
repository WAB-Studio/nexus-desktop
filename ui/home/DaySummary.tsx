import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { daySummary, onDaySummaryReady, type DaySummary as Summary, type Part } from "../api/daySummary";
import { formatMoney } from "../cards/money";
import { hourMinute } from "../inbox/delivery";
import { logoFor } from "../window/icons";

/** "Your day" (RF-44): from the evening hour on, what the day left in each app that is on. */
export function DaySummary() {
  const { t, i18n } = useTranslation();
  const [summary, setSummary] = useState<Summary | null>(null);
  useEffect(() => {
    const read = () => daySummary().then(setSummary, () => {});
    read();
    const stop = onDaySummaryReady(read);
    return () => {
      stop.then((unlisten) => unlisten());
    };
  }, []);
  if (!summary?.shown) return null;
  const duration = (seconds: number) =>
    t("window.home.day.duration", { hours: Math.floor(seconds / 3600), minutes: Math.floor((seconds % 3600) / 60) });

  return (
    <section className="panel home-day" aria-labelledby="home-day">
      <h2 id="home-day">{t("window.home.day.title")}</h2>
      <div className="home-day-grid">
        <Section module="homefund" label={t("window.home.day.spent")} part={summary.money}>
          {(spent) =>
            spent.length === 0 ? (
              <p className="item-meta">{t("window.home.day.nothingSpent")}</p>
            ) : (
              spent.map(({ currency, cents }) => (
                <div key={currency} className="home-day-value mono">
                  {formatMoney(cents, currency, i18n.language)}
                </div>
              ))
            )
          }
        </Section>
        <Section module="timelog" label={t("window.home.day.worked")} part={summary.work}>
          {(work) =>
            work.seconds === 0 ? (
              <p className="item-meta">{t("window.home.day.noWork")}</p>
            ) : (
              <>
                <div className="home-day-value mono">{duration(work.seconds)}</div>
                <ul className="home-day-list">
                  {work.apps.map(({ app, seconds }) => (
                    <li key={app} className="item-meta">
                      {app} · <span className="mono">{duration(seconds)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )
          }
        </Section>
        <Section module="meetings" label={t("window.home.day.meetings")} part={summary.meetings}>
          {(meetings) =>
            meetings.length === 0 ? (
              <p className="item-meta">{t("window.home.day.noMeetings")}</p>
            ) : (
              <ul className="home-day-list">
                {meetings.map((meeting) => (
                  <li key={meeting.startedAtMs}>
                    <div className="item-title">
                      <span className="mono item-time">{hourMinute(meeting.startedAtMs)}</span>{" "}
                      {meeting.title ?? t("window.home.day.untitled")}
                    </div>
                    {meeting.pending.length > 0 && (
                      <ul className="home-day-list home-day-pending" aria-label={t("window.home.day.pending")}>
                        {meeting.pending.map((item, i) => (
                          <li key={i} className="item-meta">
                            {item}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Section>
        <Section module="wordbook" label={t("window.home.day.words")} part={summary.words}>
          {({ words, more }) =>
            words.length === 0 ? (
              <p className="item-meta">{t("window.home.day.noWords")}</p>
            ) : (
              <>
                <div className="home-day-value mono">
                  {more ? t("window.home.day.wordsMore", { count: words.length }) : words.length}
                </div>
                <p className="item-meta">{words.join(" · ")}</p>
              </>
            )
          }
        </Section>
      </div>
    </section>
  );
}

/** A module's section; left out while the module is off, one line while its app doesn't answer. */
function Section<T>({
  module,
  label,
  part,
  children,
}: {
  module: string;
  label: string;
  part: Part<T>;
  children: (value: T) => ReactNode;
}) {
  const { t } = useTranslation();
  if (part.state === "off") return null;
  return (
    <div className="home-day-section">
      <div className="home-day-label">
        <img className="logo home-logo" src={logoFor(module)} alt="" />
        <span className="item-meta">{label}</span>
      </div>
      {part.state === "down" ? (
        <p className="item-meta">{t("window.home.day.down", { name: t(`${module}.name`) })}</p>
      ) : (
        children(part.value)
      )}
    </div>
  );
}
