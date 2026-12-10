import { useId, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { cardOptions, type Card, type FieldOption } from "../api/interpret";
import { amountProblem, formatMoney, MAX_CENTS, parseMoney } from "./money";
import { DateField } from "./DateField";
import { child } from "./pointer";

/** `label`: what the card shows for the new value, when it isn't the value itself. */
export type Edit = (path: string, value: unknown, label?: string) => void;

interface Props {
  card: Card;
  /** JSON Pointer of the value in the payload. */
  path: string;
  name: string;
  value: unknown;
  onEdit: Edit;
  onSave: () => void;
}

// RF-03: Tab walks the fields. An id shows its label and offers a list, an amount shows as money, text and
// numbers are edited in place, and a list of objects (splits) shows each item's fields.
export function Field({ card, path, name, value, onEdit, onSave }: Props) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const format = card.formats[name];
  const label = card.labels[path];
  const saveOnEnter = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onSave();
    }
  };

  let control;
  // A note's text, or any text too long for one line: several lines.
  const long =
    typeof value === "string" && (format?.kind === "longText" || value.includes("\n") || value.length > LONG);
  // A required field the phrase didn't give (`card.missing`): an empty box to fill, never a made-up value.
  const empty = value === null || value === undefined;
  if (Array.isArray(value) && value.every(isObject)) {
    control = (
      <div className="card-items">
        {value.map((item, index) => (
          <div key={index} className="card-fields card-item">
            {Object.entries(item).map(([key, inner]) => (
              <Field
                key={key}
                card={card}
                path={child(child(path, index), key)}
                name={key}
                value={inner}
                onEdit={onEdit}
                onSave={onSave}
              />
            ))}
          </div>
        ))}
      </div>
    );
  } else if ((format?.kind === "options" || format?.kind === "folders") && (typeof value === "string" || empty)) {
    control = (
      <Options
        card={card}
        id={id}
        path={path}
        name={name}
        value={value ?? ""}
        label={label}
        onEdit={onEdit}
        onKeyDown={saveOnEnter}
      />
    );
  } else if (format?.kind === "money" && (typeof value === "number" || empty)) {
    control = (
      <Money
        id={id}
        path={path}
        cents={value ?? null}
        currency={label}
        locale={i18n.language}
        onEdit={onEdit}
        onSave={onSave}
      />
    );
  } else if (typeof value === "boolean") {
    // A yes/no flag is a checkbox, never the word "true".
    control = (
      <input
        id={id}
        type="checkbox"
        className="card-check"
        defaultChecked={value}
        onChange={(event) => onEdit(path, event.target.checked)}
        onKeyDown={saveOnEnter}
      />
    );
  } else if (format?.kind === "date" && (typeof value === "string" || empty)) {
    control = <DateField id={id} path={path} value={value ?? ""} onEdit={onEdit} onSave={onSave} />;
  } else if (label === undefined && long) {
    // Enter is a new line here; Ctrl+Enter saves.
    control = (
      <span className="card-stack">
        <textarea
          id={id}
          className="card-input card-textarea"
          defaultValue={value}
          aria-describedby={`${id}-hint`}
          onChange={(event) => onEdit(path, event.target.value)}
          onKeyDown={(event) => {
            if (event.ctrlKey) saveOnEnter(event);
          }}
        />
        <span id={`${id}-hint`} className="card-hint">
          {t("bar.textHint")}
        </span>
      </span>
    );
  } else if (empty || (label === undefined && (typeof value === "string" || typeof value === "number"))) {
    control = (
      <input
        id={id}
        className="card-input"
        defaultValue={empty ? "" : String(value)}
        onChange={(event) => onEdit(path, typed(empty ? "" : (value as string | number), event.target.value))}
        onKeyDown={saveOnEnter}
      />
    );
  } else {
    control = (
      <output id={id} className="card-value">
        {label ?? display(value)}
      </output>
    );
  }

  const note = card.notes?.[path];
  return (
    <>
      <label className="card-label" htmlFor={id}>
        {t(`${card.command.module}.fields.${name}`, { defaultValue: name })}
      </label>
      {note ? (
        <span className="card-stack">
          {control}
          <span className="card-hint">{note}</span>
        </span>
      ) : (
        control
      )}
    </>
  );
}

interface MoneyProps {
  id: string;
  path: string;
  /** `null`: a required amount the phrase didn't give, empty until the person types it. */
  cents: number | null;
  currency: string | undefined;
  locale: string;
  onEdit: Edit;
  onSave: () => void;
}

// Only an amount in range reaches the card: otherwise the field says why (not a number or 0, or too large), the
// payload holds no amount (never the one before the edit) and Enter doesn't save. An out-of-range amount from the
// phrase shows the same way.
function Money({ id, path, cents, currency, locale, onEdit, onSave }: MoneyProps) {
  const { t } = useTranslation();
  const [text, setText] = useState(cents === null ? "" : formatMoney(cents, currency, locale));
  const [shown, setShown] = useState(cents);
  const [problem, setProblem] = useState(cents === null ? null : amountProblem(cents));
  // A change from outside the field (the products' sum taken as the total) shows in it.
  if (cents !== shown) {
    setShown(cents);
    if (cents !== null) setText(formatMoney(cents, currency, locale));
    setProblem(cents === null ? null : amountProblem(cents));
  }
  const errorId = `${id}-error`;
  return (
    <span className="card-money">
      <input
        id={id}
        name={path}
        className="card-input"
        value={text}
        aria-invalid={problem !== null}
        aria-describedby={problem ? errorId : undefined}
        onChange={(event) => {
          setText(event.target.value);
          const parsed = parseMoney(event.target.value);
          const wrong = amountProblem(parsed);
          setProblem(wrong);
          const value = wrong ? null : parsed;
          setShown(value);
          onEdit(path, value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (!problem) onSave();
        }}
      />
      {problem && (
        <span id={errorId} className="card-error" role="alert">
          {t(`bar.errors.${problem}`, { max: formatMoney(MAX_CENTS, currency, locale) })}
        </span>
      )}
    </span>
  );
}

interface OptionsProps {
  card: Card;
  id: string;
  path: string;
  name: string;
  value: string;
  label: string | undefined;
  onEdit: Edit;
  onKeyDown: (event: KeyboardEvent) => void;
}

// The list is read from the app the first time the field gets focus; until then only the current value shows.
function Options({ card, id, path, name, value, label, onEdit, onKeyDown }: OptionsProps) {
  const [options, setOptions] = useState<FieldOption[] | null>(null);
  const load = () => {
    if (options) return;
    setOptions([]);
    cardOptions(card.command.module, card.command.action, name).then(setOptions, () => {});
  };
  const shown = options?.some((option) => option.id === value)
    ? options
    : // The root folder is the empty value.
      [{ id: value, label: label ?? (value || "/") }, ...(options ?? [])];
  return (
    <select
      id={id}
      className="card-input"
      value={value}
      onFocus={load}
      onKeyDown={onKeyDown}
      onChange={(event) => {
        const picked = shown.find((option) => option.id === event.target.value)!;
        onEdit(path, picked.id, picked.label);
      }}
    >
      {shown.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

// Characters past which a text field gets several lines.
const LONG = 80;

// A list of texts (WordBook's translations) reads as one line.
function display(value: unknown) {
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) return value.join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// A number field stays a number unless the text isn't one; the core validates it again.
function typed(original: string | number, text: string) {
  const number = Number(text);
  return typeof original === "number" && text.trim() !== "" && Number.isFinite(number) ? number : text;
}
