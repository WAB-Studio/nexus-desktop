import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** The student's Claude plan is at its limit: when studyAid goes on. `children`: what is over it, also as it ends. */
export function UsageLimit({ until, children }: { until: number | null; children?: ReactNode }) {
  const { t, i18n } = useTranslation();
  if (!until && !children) return null;
  const at = new Date(until ?? 0);
  const say = (options: Intl.DateTimeFormatOptions) => at.toLocaleString(i18n.language, options);
  const today = at.toDateString() === new Date().toDateString();
  return (
    <section className="panel home-limit capybara-beside rise" role="status">
      {children}
      {until && (
        <p>{t(today ? "studyaid.view.limit.today" : "studyaid.view.limit.later", { time: say({ hour: "numeric", minute: "2-digit" }), day: say({ weekday: "long" }) })}</p>
      )}
    </section>
  );
}
