import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { setMeetingLabels, type PastMeeting } from "../api/meetings";
import "./MeetingsDialogs.css";
import { labelState, labelTree, normalize } from "./labels";

interface Props {
  meeting: PastMeeting;
  past: PastMeeting[];
  onChanged: () => void;
  onClose: () => void;
}

/** Meeting Transcriber's label picker: find or name a label, tick it in the project tree. */
export function LabelsPicker({ meeting, past, onChanged, onClose }: Props) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [tags, setTags] = useState(meeting.labels);
  const [query, setQuery] = useState("");
  // The tree includes this meeting's labels as they are now, before the history is read again.
  const tree = labelTree(past.map((m) => (m.id === meeting.id ? { ...m, tags } : m)));
  const typed = normalize(query);
  const shown = tree.filter((label) => !typed || label.path.includes(typed));

  useEffect(() => {
    dialog.current?.showModal?.();
  }, []);

  const save = (next: string[]) => {
    setTags(next);
    setMeetingLabels(meeting.id, next).then(onChanged, () => setTags(tags));
  };
  const toggle = (path: string) => save(tags.includes(path) ? tags.filter((tag) => tag !== path) : [...tags, path]);

  return (
    <dialog ref={dialog} className="meetings-dialog" aria-label={t("meetings.labels.title")} onClose={onClose}>
      <h2>{t("meetings.labels.title")}</h2>
      <input
        type="search"
        className="meetings-search"
        placeholder={t("meetings.labels.search")}
        aria-label={t("meetings.labels.search")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && typed && !tags.includes(typed)) {
            save([...tags, typed]);
            setQuery("");
          }
        }}
      />
      {typed && !tree.some((label) => label.path === typed) && (
        <button
          className="meetings-text-button"
          onClick={() => {
            save([...tags, typed]);
            setQuery("");
          }}
        >
          {t("meetings.labels.create", { name: `#${typed}` })}
        </button>
      )}
      <h3 className="meetings-label">{t("meetings.labels.projects")}</h3>
      {tree.length === 0 && <p className="meetings-data">{t("meetings.labels.empty")}</p>}
      <ul className="meetings-tree">
        {shown.map((label) => {
          const state = labelState(tags, label.path);
          return (
            <li key={label.path} className="meetings-tree-row" data-depth={Math.min(label.depth, 2)}>
              <label>
                <input
                  type="checkbox"
                  checked={state === true}
                  ref={(box) => {
                    if (box) box.indeterminate = state === "mixed";
                  }}
                  onChange={() => toggle(label.path)}
                />
                {label.name}
              </label>
              <span className="meetings-data">{t("meetings.labels.count", { count: label.count })}</span>
            </li>
          );
        })}
      </ul>
      <button className="meetings-text-button" onClick={() => (dialog.current?.close ? dialog.current.close() : onClose())}>
        {t("meetings.labels.close")}
      </button>
    </dialog>
  );
}
