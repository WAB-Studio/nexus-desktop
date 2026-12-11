import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../common/Button";
import { Skeleton } from "../common/Skeleton";
import { useAction } from "../common/useAction";
import "./Classes.css";
import type { Run } from "./directoryData";

type Props = {
  title: string;
  hint: string;
  /** The header's button: "Add a project". */
  addLabel: string;
  placeholder: string;
  empty: string;
  onAdd: (name: string) => Promise<unknown>;
  run: Run;
  error: string | null;
  loading: boolean;
  children: ReactNode;
};

/** One section of Settings › Labels, as Meeting Transcriber's: its title and Add button over one card of rows. */
export function ClassesSection({ title, hint, addLabel, placeholder, empty, onAdd, run, error, loading, children }: Props) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const saving = useAction(run);

  return (
    <section className="classes-section" aria-label={title}>
      <header className="classes-head">
        <h3>{title}</h3>
        <button type="button" className="row-button" aria-expanded={adding} onClick={() => setAdding(!adding)}>
          {addLabel}
        </button>
      </header>
      <div className="classes-card">
        <p className="classes-hint">{hint}</p>
        {adding && (
          <form
            className="classes-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!name.trim()) return;
              void saving.run(() =>
                onAdd(name).then(() => {
                  setName("");
                  setAdding(false);
                }),
              );
            }}
            onKeyDown={(event) => event.key === "Escape" && setAdding(false)}
          >
            <input
              className="settings-input"
              autoFocus
              aria-label={placeholder}
              placeholder={placeholder}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Button type="submit" className="row-button" disabled={!name.trim()} pending={saving.pending}>
              {t("meetingsDirectory.labels.add")}
            </Button>
            <button type="button" className="row-button" onClick={() => setAdding(false)}>
              {t("window.cancel")}
            </button>
          </form>
        )}
        {error && (
          <p role="alert" className="settings-error">
            {error}
          </p>
        )}
        {loading && <Skeleton shape="lines" count={4} />}
        {!loading && !children && <p className="classes-hint">{empty}</p>}
        {children && <ul className="classes-list">{children}</ul>}
      </div>
    </section>
  );
}

/** A row's name, its count and its buttons on one line; what it opens (rename, move) goes under it. */
export function ClassRow({
  name,
  count,
  actions,
  below,
  children,
}: {
  name: string;
  count: string;
  actions: ReactNode;
  below?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li>
      <div className="classes-row">
        <span className="classes-name">{name}</span>
        <span className="classes-count">{count}</span>
        <span className="classes-actions">{actions}</span>
      </div>
      {below}
      {children && <ul className="classes-list classes-children">{children}</ul>}
    </li>
  );
}
