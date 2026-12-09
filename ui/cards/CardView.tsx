import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { Card, CardField } from "../api/interpret";
import "./cards.css";

interface Props {
  card: Card;
  onEdit: (name: string, value: unknown) => void;
  onSave: () => void;
}

// Each module names its texts in `<module>.json`: `name`, `actions.<action>`, `fields.<field>`.
export function CardView({ card, onEdit, onSave }: Props) {
  const { t } = useTranslation();
  const { module, action } = card.command;
  return (
    <section className="card" aria-label={t(`${module}.name`, { defaultValue: module })}>
      <h2 className="card-title">
        {t(`${module}.name`, { defaultValue: module })} ·{" "}
        {t(`${module}.actions.${action}`, { defaultValue: action })}
      </h2>
      <div className="card-fields">
        {card.fields.map((field) => (
          <Field key={field.name} module={module} field={field} onEdit={onEdit} onSave={onSave} />
        ))}
      </div>
      <p className="card-hint">{t("bar.hint")}</p>
    </section>
  );
}

interface FieldProps {
  module: string;
  field: CardField;
  onEdit: Props["onEdit"];
  onSave: Props["onSave"];
}

// Text and numbers are edited in place; lists of options per field need a data source (not yet).
function Field({ module, field, onEdit, onSave }: FieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const { name, value } = field;
  const editable = typeof value === "string" || typeof value === "number";
  return (
    <>
      <label className="card-label" htmlFor={id}>
        {t(`${module}.fields.${name}`, { defaultValue: name })}
      </label>
      {editable ? (
        <input
          id={id}
          className="card-input"
          defaultValue={String(value)}
          onChange={(event) => onEdit(name, typed(value, event.target.value))}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onSave();
            }
          }}
        />
      ) : (
        <output id={id} className="card-value">
          {display(value)}
        </output>
      )}
    </>
  );
}

// A list of texts (WordBook's translations) reads as one line.
function display(value: unknown) {
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) return value.join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

// A number field stays a number unless the text isn't one; the core validates it again.
function typed(original: string | number, text: string) {
  const number = Number(text);
  return typeof original === "number" && text.trim() !== "" && Number.isFinite(number)
    ? number
    : text;
}
