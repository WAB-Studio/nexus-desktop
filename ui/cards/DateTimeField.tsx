import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DateTimeField as Field } from "../common/DateTimeField";
import type { Edit } from "./edit";
import { formatWhen, toRfc3339 } from "./when";
import "./cards.css";

interface Props {
  id: string;
  path: string;
  /** RFC 3339 with its offset, or empty. */
  value: string;
  onEdit: Edit;
  onSave: () => void;
}

// RF-62: the time reads as the person says it («hoy 15:40») and changes with the shared date and time field.
export function DateTimeField({ id, path, value, onEdit, onSave }: Props) {
  const { t, i18n } = useTranslation();
  const [ms, setMs] = useState(() => Date.parse(value));
  const valid = Number.isFinite(ms);
  return (
    <span className="card-stack">
      {valid && <output className="card-value">{formatWhen(ms, i18n.language, t)}</output>}
      <Field
        id={id}
        value={valid ? ms : null}
        onEnter={onSave}
        onChange={(next) => {
          setMs(next);
          onEdit(path, toRfc3339(next));
        }}
      />
    </span>
  );
}
