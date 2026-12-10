import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingLabels, type LabelNode } from "../api/meetingDirectory";
import { setMeetingLabels, type PastMeeting } from "../api/meetings";
import "./MeetingsDialogs.css";
import { labelState, normalize } from "./labels";

interface Props {
  meeting: PastMeeting;
  onChanged: () => void;
  onClose: () => void;
}

/** A meeting's labels. */
export function LabelsPicker({ meeting, onChanged, onClose }: Props) {
  const { t } = useTranslation();
  return (
    <LabelsDialog
      title={t("meetings.labels.title")}
      chosen={meeting.labels}
      save={(labels) => setMeetingLabels(meeting.id, labels)}
      onChanged={onChanged}
      onClose={onClose}
    />
  );
}

interface DialogProps {
  title: string;
  /** Label paths held now. */
  chosen: string[];
  save: (labels: string[]) => Promise<unknown>;
  onChanged: () => void;
  onClose: () => void;
}

/** Meeting Transcriber's label picker: find or name a label, tick it in the project tree. */
export function LabelsDialog({ title, chosen, save, onChanged, onClose }: DialogProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [tags, setTags] = useState(chosen);
  const [tree, setTree] = useState<LabelNode[]>([]);
  const [query, setQuery] = useState("");
  const typed = normalize(query);
  const shown = tree.filter((label) => !typed || label.path.toLowerCase().includes(typed));

  const load = () => meetingLabels().then(setTree, () => {});
  useEffect(() => {
    dialog.current?.showModal?.();
    load();
  }, []);

  const keep = (next: string[]) => {
    setTags(next);
    save(next).then(
      () => {
        load();
        onChanged();
      },
      () => setTags(tags),
    );
  };
  const toggle = (path: string) => keep(tags.includes(path) ? tags.filter((tag) => tag !== path) : [...tags, path]);
  const add = () => {
    const path = tree.find((label) => label.path.toLowerCase() === typed)?.path ?? typed;
    if (path && !tags.includes(path)) keep([...tags, path]);
    setQuery("");
  };

  return (
    <dialog ref={dialog} className="meetings-dialog" aria-label={title} onClose={onClose}>
      <h2>{title}</h2>
      <input
        type="search"
        className="meetings-search"
        placeholder={t("meetings.labels.search")}
        aria-label={t("meetings.labels.search")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") add();
        }}
      />
      {typed && !tree.some((label) => label.path.toLowerCase() === typed) && (
        <button className="meetings-text-button" onClick={add}>
          {t("meetings.labels.create", { name: `#${typed}` })}
        </button>
      )}
      <h3 className="meetings-label">{t("meetings.labels.projects")}</h3>
      {tree.length === 0 && <p className="meetings-data">{t("meetings.labels.empty")}</p>}
      <ul className="meetings-tree">
        {shown.map((label) => {
          const state = labelState(tags, label.path);
          return (
            <li key={label.id} className="meetings-tree-row" data-depth={Math.min(label.depth, 2)}>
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
              <span className="meetings-data">{t("meetings.labels.count", { count: label.meetings })}</span>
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
