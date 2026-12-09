import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { moveFocus } from "./keys";

interface Props<T> {
  title: string;
  empty: string;
  /** `null` while loading. */
  items: T[] | null;
  failed: boolean;
  render: (item: T) => ReactNode;
}

/** A read-only list: the first row takes Tab, the arrows move between rows. */
export function List<T>({ title, empty, items, failed, render }: Props<T>) {
  const { t } = useTranslation();
  const message = failed ? t("window.loadFailed") : items?.length === 0 ? empty : null;
  return (
    <section className="view">
      <h1>{title}</h1>
      {message && <p className="view-message">{message}</p>}
      {items && items.length > 0 && (
        <ol className="rows" aria-label={title} onKeyDown={moveFocus}>
          {items.map((item, index) => (
            <li key={index} className="row" data-item tabIndex={index === 0 ? 0 : -1}>
              {render(item)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
