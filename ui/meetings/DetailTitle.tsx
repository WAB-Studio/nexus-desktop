import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/**
 * A meeting's title, renamed in place: a click (or Enter on it) turns it into a field that looks the same; Enter or
 * leaving the field saves, Esc cancels. Only a processed meeting can be renamed.
 */
export function DetailTitle(props: { title: string; editable: boolean; onRename: (title: string) => void }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<string | null>(null);
  // Esc took the field away: the blur that may follow must not save.
  const cancelled = useRef(false);
  const edit = (title: string) => {
    cancelled.current = false;
    setEditing(title);
  };

  if (!props.editable) return <h1 className="meetings-detail-name">{props.title}</h1>;
  if (editing === null)
    return (
      <h1 className="meetings-detail-name">
        <span
          className="meetings-title-edit"
          role="button"
          tabIndex={0}
          aria-label={t("meetings.detail.rename", { title: props.title })}
          title={t("meetings.detail.renameHint")}
          onClick={() => edit(props.title)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            edit(props.title);
          }}
        >
          {props.title}
        </span>
      </h1>
    );

  const save = () => {
    if (cancelled.current) return;
    cancelled.current = true;
    const title = editing.trim();
    setEditing(null);
    if (title && title !== props.title) props.onRename(title);
  };
  return (
    <h1 className="meetings-detail-name">
      <input
        className="meetings-title-input"
        aria-label={t("meetings.detail.rename", { title: props.title })}
        autoFocus
        value={editing}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setEditing(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            save();
          } else if (event.key === "Escape") {
            // Esc only leaves the field; the detail doesn't go back to the list.
            event.preventDefault();
            event.stopPropagation();
            cancelled.current = true;
            setEditing(null);
          }
        }}
      />
    </h1>
  );
}
