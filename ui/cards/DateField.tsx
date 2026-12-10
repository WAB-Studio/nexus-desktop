import calendarIcon from "@fluentui/svg-icons/icons/calendar_20_regular.svg?raw";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Edit } from "./Field";
import "./cards.css";

type Part = "day" | "month" | "year";

/** The UI language's order of day, month and year, and its separator (es: d/m/y, en: m/d/y). */
function datePattern(locale: string): { order: Part[]; separator: string } {
  const parts = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(
    new Date(2000, 0, 2),
  );
  const order = parts.map((part) => part.type).filter((type): type is Part => ["day", "month", "year"].includes(type));
  return { order, separator: parts.find((part) => part.type === "literal")?.value ?? "/" };
}

/** An ISO day (`2026-12-03`) as the UI language writes it (`03/12/2026` in Spanish). */
function formatDay(iso: string, locale: string) {
  const [year, month, day] = iso.split("-");
  if (!day) return iso;
  const { order, separator } = datePattern(locale);
  return order.map((part) => ({ day, month, year })[part]).join(separator);
}

/**
 * The ISO day typed in the UI language's order with any separator, short forms too (`5/12/26`: a two-digit year is
 * this century's). `shape`: it isn't three numbers like a date; `missing`: it reads as a date that doesn't exist.
 */
function parseDay(text: string, locale: string): string | "shape" | "missing" {
  const numbers = text.split(/\D+/).filter(Boolean);
  const { order } = datePattern(locale);
  const value = (part: Part) => numbers[order.indexOf(part)] ?? "";
  const [day, month, year] = [Number(value("day")), Number(value("month")), value("year")];
  if (numbers.length !== 3 || !/^(\d{2}|\d{4})$/.test(year) || value("day").length > 2 || value("month").length > 2) {
    return "shape";
  }
  const fullYear = year.length === 2 ? 2000 + Number(year) : Number(year);
  const date = new Date(Date.UTC(fullYear, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "missing";
  return `${fullYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The ISO day, or null while the text isn't one. */
const isoDay = (text: string, locale: string) => {
  const day = parseDay(text, locale);
  return day === "shape" || day === "missing" ? null : day;
};

interface Props {
  id: string;
  path: string;
  /** ISO day, or empty. */
  value: string;
  onEdit: Edit;
  onSave: () => void;
  /** Empty is allowed (no limit) and is passed on as `""`. */
  optional?: boolean;
}

// RF-03: the date reads and is typed in the UI language's order, never in WebView2's own locale (a Spanish reader
// takes 12/03 for March), and is stored as an ISO day. The calendar is the browser's picker, opened from the button.
export function DateField({ id, path, value, onEdit, onSave, optional = false }: Props) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const [text, setText] = useState(value && formatDay(value, locale));
  // Why the text isn't a day yet: not shaped like a date, or a date that doesn't exist.
  const [invalid, setInvalid] = useState<"shape" | "missing" | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const errorId = `${id}-error`;
  const { order, separator } = datePattern(locale);
  const placeholder = order.map((part) => t(`bar.dateParts.${part}`)).join(separator);

  const take = (day: string, shown: string) => {
    setText(shown);
    if (optional && shown.trim() === "") {
      setInvalid(null);
      return onEdit(path, "");
    }
    const wrong = day === "shape" || day === "missing" ? day : null;
    setInvalid(wrong);
    if (!wrong) onEdit(path, day);
  };

  return (
    <span className="card-stack">
      <span className="card-date">
        <input
          id={id}
          className="card-input"
          value={text}
          placeholder={placeholder}
          inputMode="numeric"
          aria-invalid={invalid !== null}
          aria-describedby={invalid ? errorId : undefined}
          onChange={(event) => take(parseDay(event.target.value, locale), event.target.value)}
          onBlur={() => {
            const day = isoDay(text, locale);
            if (day) setText(formatDay(day, locale));
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (invalid === null) onSave();
          }}
        />
        <button
          type="button"
          className="card-date-button"
          aria-label={t("bar.calendar")}
          title={t("bar.calendar")}
          onClick={() => picker.current?.showPicker()}
        >
          <span aria-hidden dangerouslySetInnerHTML={{ __html: calendarIcon }} />
        </button>
        <input
          ref={picker}
          type="date"
          className="card-date-picker"
          tabIndex={-1}
          aria-hidden
          value={isoDay(text, locale) ?? ""}
          onChange={(event) => {
            const day = event.target.value;
            if (day) take(day, formatDay(day, locale));
          }}
        />
      </span>
      {invalid && (
        <span id={errorId} className="card-error" role="alert">
          {t(invalid === "shape" ? "bar.errors.dateShape" : "bar.errors.date", { format: placeholder })}
        </span>
      )}
    </span>
  );
}
