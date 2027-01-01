import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { onUsageLimit, usageLimit } from "../../api/studyaid";
import { follow } from "../data/follow";
import { useNow } from "../lib/useNow";

/** The student's Claude plan is at its limit: when studyAid goes on. Gone once it does. */
export function UsageLimit() {
  const { t, i18n } = useTranslation();
  const [until, setUntil] = useState<number | null>(null);
  useEffect(() => follow(usageLimit, onUsageLimit, setUntil), []);
  const now = useNow(Boolean(until), 15_000);
  if (!until || until <= now) return null;
  const at = new Date(until);
  const say = (options: Intl.DateTimeFormatOptions) => at.toLocaleString(i18n.language, options);
  const today = at.toDateString() === new Date(now).toDateString();
  return (
    <section className="panel home-limit rise" role="status">
      <p>{t(today ? "studyaid.view.limit.today" : "studyaid.view.limit.later", { time: say({ hour: "numeric", minute: "2-digit" }), day: say({ weekday: "long" }) })}</p>
    </section>
  );
}
