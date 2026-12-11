import { useId, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { Card, CardProblems } from "../api/interpret";
import { formatMoney, parseMoney } from "./money";
import { DateField } from "./DateField";
import { DateTimeField } from "./DateTimeField";
import { Options } from "./Options";
import { SecretField } from "./SecretField";
import { child } from "./pointer";

/**
 * `label`: what the card shows for the new value, when it isn't the value itself; `currency`: a picked account's
 * (R4-14).
 */
export type Edit = (path: string, value: unknown, label?: string, currency?: string) => void;

interface Props {
  card: Card;
  /** The core's answer for the card (null until it comes). */
  problems: CardProblems | null;
  /** JSON Pointer of the value in the payload. */
  path: string;
  name: string;
  value: unknown;
  onEdit: Edit;
  onSave: () => void;
  /** R4-08: a list that failed loads on Retry. */
  onRecovered?: () => void;
}

// RF-03: Tab walks the fields. An id shows its label and offers a list, an amount shows as money, text and
// numbers are edited in place, and a list of objects (splits) shows each item's fields.
export function Field({ card, problems, path, name, value, onEdit, onSave, onRecovered }: Props) {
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
                problems={problems}
                path={child(child(path, index), key)}
                name={key}
                value={inner}
                onEdit={onEdit}
                onSave={onSave}
                onRecovered={onRecovered}
              />
            ))}
          </div>
        ))}
      </div>
    );
  } else if (format?.kind === "secret" && (typeof value === "string" || empty)) {
    control = <SecretField id={id} path={path} value={value ?? ""} onEdit={onEdit} onSave={onSave} />;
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
        onRecovered={onRecovered}
      />
    );
  } else if (format?.kind === "money" && (typeof value === "number" || empty)) {
    control = (
      <Money
        id={id}
        path={path}
        cents={value ?? null}
        currency={label}
        problem={problems?.amounts[path] ?? null}
        mismatch={path === "/amountCents" ? (problems?.currency ?? null) : null}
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
  } else if (format?.kind === "dateTime" && (typeof value === "string" || empty)) {
    control = <DateTimeField id={id} path={path} value={value ?? ""} onEdit={onEdit} onSave={onSave} />;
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
  // A tile: the field's name over its value.
  return (
    <div className="card-field">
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
    </div>
  );
}

interface MoneyProps {
  id: string;
  path: string;
  /** `null`: a required amount the phrase didn't give, empty until the person types it. */
  cents: number | null;
  currency: string | undefined;
  /** The core's reason the amount can't be saved (out of range). */
  problem: CardProblems["amounts"][string] | null;
  /** The amount is in another currency than the app would record it in (R4-14). */
  mismatch: CardProblems["currency"];
  locale: string;
  onEdit: Edit;
  onSave: () => void;
}

// Text that isn't a number leaves no amount in the payload (never the one before the edit) and the field says so.
// The core says when an amount, typed or from the phrase, is out of range or in another currency than the
// account's; either blocks Save, and typing the amount again takes it in the currency it will be recorded in.
function Money({ id, path, cents, currency, problem: outOfRange, mismatch, locale, onEdit, onSave }: MoneyProps) {
  const { t } = useTranslation();
  const [text, setText] = useState(cents === null ? "" : formatMoney(cents, currency, locale));
  const [shown, setShown] = useState(cents);
  const [unreadable, setUnreadable] = useState(false);
  // A change from outside the field (the products' sum taken as the total) shows in it.
  if (cents !== shown) {
    setShown(cents);
    if (cents !== null) setText(formatMoney(cents, currency, locale));
    setUnreadable(false);
  }
  const problem = unreadable ? ({ kind: "amount" } as const) : outOfRange;
  const errorId = `${id}-error`;
  const wrong = problem !== null || mismatch !== null;
  return (
    <span className="card-money">
      <input
        id={id}
        name={path}
        className="card-input"
        value={text}
        aria-invalid={wrong}
        aria-describedby={wrong ? errorId : undefined}
        onChange={(event) => {
          setText(event.target.value);
          const parsed = parseMoney(event.target.value);
          setUnreadable(parsed === null);
          setShown(parsed);
          onEdit(path, parsed, mismatch?.sent);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (!wrong) onSave();
        }}
      />
      {problem ? (
        <span id={errorId} className="card-error" role="alert">
          {problem.kind === "amountTooLarge"
            ? t("bar.errors.amountTooLarge", { max: formatMoney(problem.max, currency, locale) })
            : t("bar.errors.amount")}
        </span>
      ) : (
        mismatch && (
          <span id={errorId} className="card-error" role="alert">
            {t("bar.errors.currency", { ...mismatch })}
          </span>
        )
      )}
    </span>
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
