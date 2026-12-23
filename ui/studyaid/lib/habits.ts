import type { Cadence } from "studyaid-client/habits";
import i18n from "../i18n";
import { weekdayName } from "./time";

export function cadenceText(cadence: Cadence): string {
  if (cadence.kind === "daily") return i18n.t("habits.cadence.daily", { ns: "home" });
  if (cadence.kind === "weekdays") return cadence.days.map(weekdayName).join(", ");
  return i18n.t("habits.cadence.perWeek", { ns: "home", count: cadence.n });
}
