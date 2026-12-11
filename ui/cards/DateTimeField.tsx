import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Edit } from "./Field";
import { formatWhen, fromLocalInput, toLocalInput, toRfc3339 } from "./when";
import "./cards.css";

interface Props {
  id: string;
  path: string;
  /** RFC 3339 with its offset, or empty. */
  value: string;
  onEdit: Edit;
  onSave: () => void;
}

// RF-62: the time reads as the person says it («hoy 15:40») and changes with the system's date and time picker.
export function DateTimeField({ id, path, value, onEdit, onSave }: Props) {
  const { t, i18n } = useTranslation();
  const [ms, setMs] = useState(() => Date.parse(value));
  const valid = Number.isFinite(ms);
  return (
    <span className="card-stack">
      {valid && <output className="card-value">{formatWhen(ms, i18n.language, t)}</output>}
      <input
        id={id}
        type="datetime-local"
        className="card-input"
        defaultValue={valid ? toLocalInput(ms) : ""}
        onChange={(event) => {
          const next = fromLocalInput(event.target.value);
          if (next === null) return;
          setMs(next);
          onEdit(path, toRfc3339(next));
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          onSave();
        }}
      />
    </span>
  );
}
