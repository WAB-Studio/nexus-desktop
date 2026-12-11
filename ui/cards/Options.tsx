import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { cardOptions, type Card, type FieldOption } from "../api/interpret";
import { Picker } from "../common/Picker";
import { TreePicker, type TreeChoice } from "../common/TreePicker";
import type { Edit } from "./edit";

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
// the first time the tree opens; its root is the empty value, and a folder typed in its search is a new one.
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
  const picker = useRef<HTMLButtonElement>(null);

  const load = (fresh = false) => {
    const key = `${card.command.id}:${name}`;
    if (fresh) lists.delete(key);
    if (!lists.has(key)) lists.set(key, cardOptions(module, action, name));
    setFailed(false);
    // Retry goes away as it is pressed: the keyboard moves to the list rather than to the page, where Esc and typing
    // would reach nothing (R4-09).
    if (fresh) picker.current?.focus();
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

  const field = t(`${module}.fields.${name}`, { defaultValue: name });
  const list = t(`bar.options.lists.${format?.kind === "options" ? format.tool : "read_index"}`, { defaultValue: field });
  const moduleName = t(`${module}.name`, { defaultValue: module });

  let control;
  if (folders) {
    const root = t("bar.folders.root");
    control = (
      <TreePicker
        buttonRef={picker}
        id={id}
        label={field}
        value={value}
        shown={value ? value.split("/").join(" › ") : root}
        choices={folderTree(options ?? [], root)}
        searchLabel={t("bar.folders.search")}
        newLabel={(typed) => t("bar.folders.new", { name: folderPath(typed) })}
        invalid={failed}
        onOpen={() => {
          if (!options) load();
        }}
        onKeyDown={onKeyDown}
        onChange={(picked) => onEdit(path, folderPath(picked))}
      />
    );
  } else {
    // Empty until picked; while the list loads, the card's own name for its value.
    const shown: FieldOption[] = options?.some((option) => option.id === value)
      ? options
      : [...(value && options === null && !failed ? [{ id: value, label: label ?? value }] : []), ...(options ?? [])];
    control = (
      <Picker
        buttonRef={picker}
        id={id}
        label={field}
        value={value}
        invalid={failed || unknown !== null}
        onKeyDown={onKeyDown}
        onChange={(picked) => {
          const option = shown.find((row) => row.id === picked)!;
          setUnknown(null);
          onEdit(path, option.id, option.label, option.currency);
        }}
        choices={shown.map((option) => ({ value: option.id, label: option.label }))}
      />
    );
  }

  return (
    <>
      {control}
      {failed && (
        <span className="card-error card-retry" role="alert">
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
    </>
  );
}

/** A folder as typed: `/ TechSed / Nuevo /` → `TechSed/Nuevo`; the root is empty. */
const folderPath = (typed: string) =>
  typed
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean)
    .join("/");

/** Nodex's folder paths as a tree: the root first, then each folder under its parent, by name. */
function folderTree(rows: FieldOption[], root: string): TreeChoice[] {
  const paths = rows.map((row) => row.id).filter(Boolean);
  const parts = (path: string) => path.split("/");
  paths.sort((a, b) => {
    const [x, y] = [parts(a), parts(b)];
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const order = x[i].localeCompare(y[i]);
      if (order) return order;
    }
    return x.length - y.length;
  });
  return [
    { value: "", name: root, path: root, depth: 0 },
    ...paths.map((path) => ({
      value: path,
      name: parts(path).at(-1)!,
      path: parts(path).join(" › "),
      depth: parts(path).length - 1,
    })),
  ];
}
