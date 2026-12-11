import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { meetingLabels, type LabelNode } from "../api/meetingDirectory";
import { setMeetingLabels, type PastMeeting } from "../api/meetings";
import "./MeetingsDialogs.css";
import { labelState, normalize } from "./labels";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { TagsDialog } from "./TagsDialog";

interface Props {
  meeting: PastMeeting;
  /** `label`: its one place in the labels tree; `tags`: its flat tags (types). */
  part: "label" | "tags";
  onChanged: () => void;
  onClose: () => void;
}

/** A meeting's label, or its tags: never the two in one list. */
export function LabelsPicker({ meeting, part, onChanged, onClose }: Props) {
  const { t } = useTranslation();
  if (part === "tags") return <TagsDialog meeting={meeting} onChanged={onChanged} onClose={onClose} />;
  return (
    <LabelsDialog
      title={t("meetings.labels.label")}
      chosen={meeting.labels}
      single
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
  /** A meeting has one place in the tree: choosing a label replaces it. People can have several. */
  single?: boolean;
  onChanged: () => void;
  onClose: () => void;
}

/** Meeting Transcriber's label picker: find or name a label, tick it in the project tree. */
export function LabelsDialog({ title, chosen, save, single, onChanged, onClose }: DialogProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [tags, setTags] = useState(chosen);
  const [tree, setTree] = useState<LabelNode[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const failed = (e: unknown) => {
    setError(errorCode(e));
    onChanged();
  };
  const typed = normalize(query);
  const shown = tree.filter((label) => !typed || label.path.toLowerCase().includes(typed));

  const load = () => meetingLabels().then(setTree, () => {});
  useEffect(() => {
    dialog.current?.showModal?.();
    load();
  }, []);

  // One save at a time: each sends the whole list, so the next must start from what this one saved.
  const saving = useAction((call: () => Promise<unknown>) => call());
  const keep = (next: string[]) =>
    void saving.run(() => {
      setTags(next);
      return save(next).then(
        () => {
          setError(null);
          load();
          onChanged();
        },
        (e) => {
          setTags(tags);
          failed(e);
        },
      );
    });
  const toggle = (path: string) => {
    if (tags.includes(path)) keep(tags.filter((tag) => tag !== path));
    else keep(single ? [path] : [...tags, path]);
  };
  const add = () => {
    const path = tree.find((label) => label.path.toLowerCase() === typed)?.path ?? typed;
    if (path && !tags.includes(path)) keep(single ? [path] : [...tags, path]);
    setQuery("");
  };

  return (
    <dialog ref={dialog} className="meetings-dialog" aria-label={title} onClose={onClose}>
      <h2>{title}</h2>
      {error && (
        <p className="meetings-status attention" role="alert">
          {t(`meetings.errors.${error}`, { defaultValue: t("meetings.errors.failed") })}
        </p>
      )}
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
        <Button className="meetings-text-button" pending={saving.pending} onClick={add}>
          {/* As it will show: labels are lowercase paths without "#" (R3-07). */}
          {t("meetings.labels.create", { name: typed })}
        </Button>
      )}
      {tree.length === 0 && <p className="meetings-data">{t("meetings.labels.empty")}</p>}
      <ul className="meetings-tree">
        {shown.map((label) => {
          const state = labelState(tags, label.path);
          return (
            <li key={label.id} className="meetings-tree-row" data-depth={Math.min(label.depth, 2)}>
              <label>
                <input
                  type={single ? "radio" : "checkbox"}
                  name={single ? "meeting-label" : undefined}
                  checked={state === true}
                  ref={(box) => {
                    if (box) box.indeterminate = state === "mixed";
                  }}
                  disabled={saving.pending}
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
