import { useId, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { Card, CardProblems } from "../api/interpret";
import { Batch } from "./Batch";
import { DateField } from "../common/DateField";
import { DateTimeField } from "./DateTimeField";
import type { Edit } from "./edit";
import { LongText } from "./LongText";
import { MoneyField } from "./MoneyField";
import { Options } from "./Options";
import { child } from "./pointer";
import { SecretField } from "./SecretField";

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

// RF-03: one row per field, its name then its control; Tab walks them and Enter saves. An id is picked from its
// app's list, an amount shows as money, a long text as Markdown across the card, and a list of objects (a receipt's
// products) as a group of rows per item, folded per item in a batch (RF-70).
export function Field(props: Props) {
  const { card, problems, path, name, value, onEdit, onSave, onRecovered } = props;
  const { t } = useTranslation();
  const id = useId();
  const format = card.formats[name];
  const label = card.labels[path];
  const title = t(`${card.command.module}.fields.${name}`, { defaultValue: name });
  // A required field the phrase didn't give (`card.missing`): an empty box to fill, never a made-up value.
  const empty = value === null || value === undefined;
  const saveOnEnter = (event: KeyboardEvent) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    onSave();
  };

  if (format?.kind === "batch" && Array.isArray(value) && value.every(isObject))
    return (
      <Batch id={id} title={title} path={path} items={value} onEdit={onEdit}>
        {(item, index) =>
          Object.entries(item).map(([key, inner]) => (
            <Field {...props} key={key} path={child(child(path, index), key)} name={key} value={inner} />
          ))
        }
      </Batch>
    );
  if (Array.isArray(value) && value.every(isObject))
    return (
      <div className="card-row card-wide" role="group" aria-labelledby={id}>
        <span id={id} className="card-label">
          {title}
        </span>
        {value.map((item, index) => (
          <div key={index} className="card-item">
            {Object.entries(item).map(([key, inner]) => (
              <Field {...props} key={key} path={child(child(path, index), key)} name={key} value={inner} />
            ))}
          </div>
        ))}
      </div>
    );

  // A note's text, or any text too long for one line, takes the card's width.
  const long =
    label === undefined &&
    typeof value === "string" &&
    (format?.kind === "longText" || value.includes("\n") || value.length > LONG);
  let control;
  if (long) {
    control = <LongText id={id} path={path} value={value} onEdit={onEdit} onSave={onSave} />;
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
      <MoneyField
        id={id}
        path={path}
        cents={value ?? null}
        currency={label}
        problem={problems?.amounts[path] ?? null}
        mismatch={path === "/amountCents" ? (problems?.currency ?? null) : null}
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
        className="check"
        defaultChecked={value}
        onChange={(event) => onEdit(path, event.target.checked)}
        onKeyDown={saveOnEnter}
      />
    );
  } else if (format?.kind === "date" && (typeof value === "string" || empty)) {
    control = <DateField id={id} value={value ?? ""} onChange={(day) => onEdit(path, day)} onEnter={onSave} />;
  } else if (format?.kind === "dateTime" && (typeof value === "string" || empty)) {
    control = <DateTimeField id={id} path={path} value={value ?? ""} onEdit={onEdit} onSave={onSave} />;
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
    <div className={long ? "card-row card-wide" : "card-row"}>
      <label className="card-label" htmlFor={id}>
        {title}
      </label>
      <div className="card-control">
        {control}
        {note && <span className="card-note">{note}</span>}
      </div>
    </div>
  );
}

// Characters past which a text field takes the card's width.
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
