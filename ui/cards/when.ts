import type { TFunction } from "i18next";

const pad = (n: number) => String(n).padStart(2, "0");
const DAY_MS = 86_400_000;

/** RF-62: a moment as a person says it: «hoy 15:40», «mañana 08:00», «vie 18 dic 09:30». */
export function formatWhen(ms: number, locale: string, t: TFunction) {
  const at = new Date(ms);
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(at) - startOfDay(new Date())) / DAY_MS);
  const day =
    days === 0
      ? t("reminders.when.today")
      : days === 1
        ? t("reminders.when.tomorrow")
        : new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(at);
  return `${day} ${time}`;
}

/** The value of an `<input type="datetime-local">`: local time, to the minute. */
export function toLocalInput(ms: number) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Unix ms of a `datetime-local` value (read as local time), or null while it is incomplete. */
export function fromLocalInput(value: string) {
  const ms = new Date(value).getTime();
  return value && Number.isFinite(ms) ? ms : null;
}

/** RFC 3339 with this PC's offset, as the core stores a reminder's time: `2026-12-11T15:40:00-05:00`. */
export function toRfc3339(ms: number) {
  const offset = -new Date(ms).getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const zone = `${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  return `${toLocalInput(ms)}:00${zone}`;
}
