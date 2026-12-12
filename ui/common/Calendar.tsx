import leftIcon from "@fluentui/svg-icons/icons/chevron_left_20_regular.svg?raw";
import rightIcon from "@fluentui/svg-icons/icons/chevron_right_20_regular.svg?raw";
import { useEffect, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { isoOf, splitMoment } from "./dates";
import { Icon } from "./Icon";

type WeekLocale = Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };

/** The locale's first day of the week, 0 = Sunday (en: Sunday, es: Monday). */
function firstWeekday(locale: string) {
  const info = new Intl.Locale(locale) as WeekLocale;
  return ((info.getWeekInfo?.() ?? info.weekInfo)?.firstDay ?? 1) % 7;
}

const dateOf = (iso: string) => {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
};
const isoAt = (date: Date) => isoOf(date.getFullYear(), date.getMonth(), date.getDate());
const shift = (iso: string, days: number, months = 0) => {
  const date = dateOf(iso);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  // A month later from 31 Jan is the last day of February, not 3 March.
  date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()) + days);
  return isoAt(date);
};

/**
 * The app's month grid, used instead of the browser's date picker. The arrows move a day or a week, PageUp/PageDown a
 * month, Home/End the week's ends; Enter picks, Esc closes only the calendar.
 */
export function Calendar({
  value,
  onPick,
  onClose,
  ref,
  up,
}: {
  value: string;
  onPick: (iso: string) => void;
  onClose: () => void;
  ref?: Ref<HTMLDivElement>;
  /** Opens above its field. */
  up?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const today = splitMoment(Date.now())[0];
  const [focus, setFocus] = useState(value || today);
  const grid = useRef<HTMLDivElement>(null);
  // The day takes the keyboard on opening and on a key; the month buttons keep it.
  const takeFocus = useRef(true);

  useEffect(() => {
    if (!takeFocus.current) return;
    takeFocus.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
  }, [focus]);

  const first = dateOf(focus);
  first.setDate(1);
  const start = firstWeekday(locale);
  const blanks = (first.getDay() - start + 7) % 7;
  const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = [
    ...Array<null>(blanks).fill(null),
    ...Array.from({ length }, (_, i) => isoOf(first.getFullYear(), first.getMonth(), i + 1)),
  ];
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const longDay = new Intl.DateTimeFormat(locale, { dateStyle: "full" });
  // 4 Jan 1970 was a Sunday.
  const names = Array.from({ length: 7 }, (_, i) => weekday.format(new Date(1970, 0, 4 + ((start + i) % 7))));

  const keys = (event: KeyboardEvent) => {
    const column = (dateOf(focus).getDay() - start + 7) % 7;
    const moves: Record<string, () => string> = {
      ArrowLeft: () => shift(focus, -1),
      ArrowRight: () => shift(focus, 1),
      ArrowUp: () => shift(focus, -7),
      ArrowDown: () => shift(focus, 7),
      PageUp: () => shift(focus, 0, -1),
      PageDown: () => shift(focus, 0, 1),
      Home: () => shift(focus, -column),
      End: () => shift(focus, 6 - column),
    };
    if (moves[event.key]) {
      takeFocus.current = true;
      setFocus(moves[event.key]());
    }
    else if (event.key === "Escape") {
      // The calendar only: the view's own Esc must not leave the page too.
      event.stopPropagation();
      onClose();
    } else return;
    event.preventDefault();
  };

  return (
    <div className={up ? "calendar up" : "calendar"} ref={ref} data-action="calendar">
      <div className="calendar-header">
        <button
          type="button"
          className="date-button"
          aria-label={t("common.date.previousMonth")}
          title={t("common.date.previousMonth")}
          onClick={() => setFocus(shift(focus, 0, -1))}
        >
          <Icon svg={leftIcon} />
        </button>
        <span className="calendar-month" aria-live="polite">
          {new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(first)}
        </span>
        <button
          type="button"
          className="date-button"
          aria-label={t("common.date.nextMonth")}
          title={t("common.date.nextMonth")}
          onClick={() => setFocus(shift(focus, 0, 1))}
        >
          <Icon svg={rightIcon} />
        </button>
      </div>
      <div className="calendar-grid" role="grid" ref={grid} onKeyDown={keys}>
        <div role="row" className="calendar-week">
          {names.map((name) => (
            <span key={name} role="columnheader" className="calendar-weekday">
              {name}
            </span>
          ))}
        </div>
        {weeks.map((week) => (
          <div role="row" className="calendar-week" key={week.find(Boolean)}>
            {week.map((day, i) =>
              day ? (
                <span role="gridcell" key={day} aria-selected={day === value}>
                  <button
                    type="button"
                    data-day={day}
                    className={day === today ? "calendar-day today" : "calendar-day"}
                    tabIndex={day === focus ? 0 : -1}
                    aria-label={longDay.format(dateOf(day))}
                    aria-current={day === today ? "date" : undefined}
                    onClick={() => onPick(day)}
                  >
                    {Number(day.slice(8))}
                  </button>
                </span>
              ) : (
                <span role="gridcell" key={`blank-${i}`} />
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
