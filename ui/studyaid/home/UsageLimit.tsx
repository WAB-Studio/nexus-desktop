import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { onUsageLimit, usageLimit } from "../../api/studyaid";
import { follow } from "../data/follow";
import { useNow } from "../lib/useNow";

/** The student's Claude plan is at its limit: when studyAid goes on. */
export function UsageLimit() {
  const { t, i18n } = useTranslation();
  const until = useUsageLimit();
  if (!until) return null;
  const at = new Date(until);
  const say = (options: Intl.DateTimeFormatOptions) => at.toLocaleString(i18n.language, options);
  const today = at.toDateString() === new Date().toDateString();
  return (
    <section className="panel home-limit rise" role="status">
      <p>{t(today ? "studyaid.view.limit.today" : "studyaid.view.limit.later", { time: say({ hour: "numeric", minute: "2-digit" }), day: say({ weekday: "long" }) })}</p>
    </section>
  );
}

/** Until when the student's Claude plan is at its limit; null once it is not. */
function useUsageLimit() {
  const [until, setUntil] = useState<number | null>(null);
  useEffect(() => follow(usageLimit, onUsageLimit, setUntil), []);
  // Nobody says anything at the hour itself.
  const now = useNow(until !== null, 15_000);
  if (until !== null && until <= now) setUntil(null);
  return until !== null && until > now ? until : null;
}
