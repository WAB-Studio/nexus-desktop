import { useTranslation } from "react-i18next";
import { useConnection } from "../data/connection";
import { useStatus } from "../data/status";
import { useNow } from "../lib/useNow";

/** The student's Claude plan is at its limit: when studyAid goes on. Where everything stops for it, it is said above every
 * screen. */
export function UsageLimit() {
  const until = useUsageLimit();
  const say = useLimitText();
  if (useConnection().off || !until) return null;
  return (
    <section className="panel home-limit rise" role="status">
      <p>{say(until)}</p>
    </section>
  );
}

export function useLimitText() {
  const { t, i18n } = useTranslation();
  return (until: number) => {
    const at = new Date(until);
    const say = (options: Intl.DateTimeFormatOptions) => at.toLocaleString(i18n.language, options);
    const today = at.toDateString() === new Date().toDateString();
    return t(today ? "studyaid.view.limit.today" : "studyaid.view.limit.later", { time: say({ hour: "numeric", minute: "2-digit" }), day: say({ weekday: "long" }) });
  };
}

/** Until when the student's Claude plan is at its limit; null once it is not. */
function useUsageLimit() {
  const said = useStatus().data?.limitUntil;
  const until = said ? Date.parse(said) : null;
  // Nobody says anything at the hour itself.
  const now = useNow(until !== null, 15_000);
  return until !== null && until > now ? until : null;
}
