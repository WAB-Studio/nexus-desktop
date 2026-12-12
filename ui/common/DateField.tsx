import calendarIcon from "@fluentui/svg-icons/icons/calendar_20_regular.svg?raw";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Calendar } from "./Calendar";
import { datePattern, formatDay, isoDay, parseDay } from "./dates";
import { Icon } from "./Icon";
import "./DateField.css";

/** The UI language's date shape, `dd/mm/aaaa` in Spanish. */
export function useDateShape() {
  const { t, i18n } = useTranslation();
  const { order, separator } = datePattern(i18n.language);
  return order.map((part) => t(`common.date.parts.${part}`)).join(separator);
}

/**
 * The app's date field, used instead of every native date input (the browser's follows WebView2's locale and
 * Windows' light picker): typed in the UI language's order (a Spanish reader takes 12/03 for March) or picked on the
 * themed `Calendar`, and passed on as an ISO day.
 */
export function DateField(props: {
  id?: string;
  /** When no `<label htmlFor>` names it. */
  label?: string;
  /** ISO day, or empty. */
  value: string;
  /** A day, or `""` when an `optional` field is emptied. */
  onChange: (day: string) => void;
  /** Empty is allowed. */
  optional?: boolean;
  onEnter?: () => void;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const shape = useDateShape();
  const [text, setText] = useState(props.value && formatDay(props.value, locale));
  // Why the text isn't a day yet: not shaped like a date, or a date that doesn't exist.
  const [invalid, setInvalid] = useState<"shape" | "missing" | null>(null);
  const [open, setOpen] = useState(false);
  // The calendar opens above the box when the window has no room for it below.
  const [up, setUp] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLSpanElement>(null);
  const calendar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => root.current?.contains(event.target as Node) || setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  useLayoutEffect(() => {
    const shown = calendar.current;
    if (!open || !shown) return setUp(false);
    const below = shown.getBoundingClientRect();
    const above = root.current!.getBoundingClientRect().top;
    setUp(below.bottom > window.innerHeight && above > below.height);
  }, [open]);
  const errorId = `${props.id ?? "date"}-error`;

  const take = (day: string, shown: string) => {
    setText(shown);
    if (props.optional && shown.trim() === "") {
      setInvalid(null);
      return props.onChange("");
    }
    const wrong = day === "shape" || day === "missing" ? day : null;
    setInvalid(wrong);
    if (!wrong) props.onChange(day);
  };
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  return (
    <span className="date-field" ref={root} data-action="date">
      <span className="date-box">
        <input
          id={props.id}
          className="date-input"
          value={text}
          placeholder={shape}
          inputMode="numeric"
          aria-label={props.label}
          aria-invalid={invalid !== null}
          aria-describedby={invalid ? errorId : undefined}
          disabled={props.disabled}
          autoFocus={props.autoFocus}
          onChange={(event) => take(parseDay(event.target.value, locale), event.target.value)}
          onBlur={() => {
            const day = isoDay(text, locale);
            if (day) setText(formatDay(day, locale));
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !props.onEnter) return;
            event.preventDefault();
            if (invalid === null) props.onEnter();
          }}
        />
        <button
          ref={button}
          type="button"
          className="date-button"
          aria-label={t("common.date.calendar")}
          title={t("common.date.calendar")}
          aria-expanded={open}
          disabled={props.disabled}
          onClick={() => setOpen(!open)}
        >
          <Icon svg={calendarIcon} />
        </button>
      </span>
      {open && (
        <Calendar
          ref={calendar}
          up={up}
          value={isoDay(text, locale) ?? ""}
          onClose={close}
          onPick={(day) => {
            take(day, formatDay(day, locale));
            close();
          }}
        />
      )}
      {invalid && (
        <span id={errorId} className="date-error" role="alert">
          {t(invalid === "shape" ? "common.date.errors.shape" : "common.date.errors.missing", { format: shape })}
        </span>
      )}
    </span>
  );
}
