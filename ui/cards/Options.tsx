import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { cardOptions, type Card, type FieldOption } from "../api/interpret";
import type { Edit } from "./Field";

// One read per card and field: a receipt's products share their category list.
const lists = new Map<string, Promise<FieldOption[]>>();

interface Props {
  card: Card;
  id: string;
  path: string;
  name: string;
  value: string;
  label: string | undefined;
  onEdit: Edit;
  onKeyDown: (event: KeyboardEvent) => void;
  /** R4-08: the list loads on Retry after failing; the card is read again with the app's lists. */
  onRecovered?: () => void;
}

// RF-03, RF-10: an id is picked from the app's own list. An id list is read as the card opens, and the value must be
// one of its rows: a name becomes its id, anything else (Claude's guess) is cleared, so it is never shown as if it
// were real nor sent. While the list can't be read the field is empty and says so, with Retry. A folder list is read
// the first time the field gets focus; its root is the empty value.
export function Options({ card, id, path, name, value, label, onEdit, onKeyDown, onRecovered }: Props) {
  const { t } = useTranslation();
  const { module, action } = card.command;
  const format = card.formats[name];
  const folders = format?.kind === "folders";
  const [options, setOptions] = useState<FieldOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  // What the card arrived with, to resolve again after a Retry.
  const guess = useRef({ value, label });
  const [unknown, setUnknown] = useState<string | null>(null);
  const select = useRef<HTMLSelectElement>(null);

  const load = (fresh = false) => {
    const key = `${card.command.id}:${name}`;
    if (fresh) lists.delete(key);
    if (!lists.has(key)) lists.set(key, cardOptions(module, action, name));
    setFailed(false);
    // Retry goes away as it is pressed: the keyboard moves to the list rather than to the page, where Esc and typing
    // would reach nothing (R4-09).
    if (fresh) select.current?.focus();
    lists.get(key)!.then(
      (rows) => {
        setOptions(rows);
        if (fresh && onRecovered) onRecovered();
        else if (!folders) resolve(rows);
      },
      () => {
        lists.delete(key);
        setFailed(true);
        if (!folders && value) onEdit(path, undefined);
      },
    );
  };

  const resolve = (rows: FieldOption[]) => {
    const wanted = value || guess.current.value;
    if (!wanted) return;
    // The id is already right: only its account's currency is new to the card (R4-14).
    const exact = rows.find((row) => row.id === wanted);
    if (exact) {
      if (value !== exact.id || exact.currency) onEdit(path, exact.id, label ?? exact.label, exact.currency);
      return;
    }
    const named = (guess.current.label ?? wanted).toLowerCase();
    const match = rows.find((row) => row.label.toLowerCase() === named || row.label.toLowerCase() === wanted.toLowerCase());
    if (match) return onEdit(path, match.id, match.label, match.currency);
    setUnknown(guess.current.label ?? wanted);
    if (value) onEdit(path, undefined);
  };

  useEffect(() => {
    if (!folders) load();
  }, []);

  const loaded = options?.some((option) => option.id === value);
  const shown: FieldOption[] = loaded
    ? options!
    : folders
      ? [{ id: value, label: label ?? (value || "/") }, ...(options ?? [])]
      : // Empty until picked; while the list loads, the card's own name for its value.
        [{ id: value, label: value && options === null && !failed ? (label ?? value) : t("bar.options.pick") }, ...(options ?? [])];
  const list = t(`bar.options.lists.${format?.kind === "options" ? format.tool : "read_index"}`, {
    defaultValue: t(`${module}.fields.${name}`, { defaultValue: name }),
  });
  const moduleName = t(`${module}.name`, { defaultValue: module });

  return (
    <span className="card-stack">
      <select
        ref={select}
        id={id}
        className="card-input"
        value={value}
        aria-invalid={failed || unknown !== null}
        onFocus={() => {
          if (folders && !options) load();
        }}
        onKeyDown={onKeyDown}
        onChange={(event) => {
          const picked = shown.find((option) => option.id === event.target.value)!;
          setUnknown(null);
          onEdit(path, picked.id, picked.label, picked.currency);
        }}
      >
        {shown.map((option) => (
          <option key={option.id} value={option.id} disabled={!folders && option.id === ""}>
            {option.label}
          </option>
        ))}
      </select>
      {failed && (
        <span className="card-error card-gap" role="alert">
          <span>{t("bar.options.failed", { list, module: moduleName })}</span>
          <button type="button" className="card-button" onClick={() => load(true)}>
            {t("bar.send.retry")}
          </button>
        </span>
      )}
      {unknown !== null && !failed && (
        <span className="card-error" role="alert">
          {t("bar.options.unknown", { value: unknown, module: moduleName })}
        </span>
      )}
    </span>
  );
}
