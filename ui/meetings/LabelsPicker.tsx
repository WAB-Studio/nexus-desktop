import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { meetingLabels, meetingTypes, setMeetingTypes, type LabelNode, type MeetingType } from "../api/meetingDirectory";
import { setMeetingLabels, type PastMeeting } from "../api/meetings";
import "./MeetingsDialogs.css";
import { labelState, normalize } from "./labels";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";

interface Props {
  meeting: PastMeeting;
  onChanged: () => void;
  onClose: () => void;
}

/** A meeting's labels and types. */
export function LabelsPicker({ meeting, onChanged, onClose }: Props) {
  const { t } = useTranslation();
  return (
    <LabelsDialog
      title={t("meetings.labels.titleWithTypes")}
      chosen={meeting.labels}
      save={(labels) => setMeetingLabels(meeting.id, labels)}
      types={{ chosen: meeting.types, save: (types) => setMeetingTypes(meeting.id, types) }}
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
  /** Meetings also have types (#Demo); people don't. */
  types?: { chosen: string[]; save: (types: string[]) => Promise<unknown> };
  onChanged: () => void;
  onClose: () => void;
}

/** Meeting Transcriber's label picker: find or name a label, tick it in the project tree. */
export function LabelsDialog({ title, chosen, save, types, onChanged, onClose }: DialogProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [tags, setTags] = useState(chosen);
  const [tree, setTree] = useState<LabelNode[]>([]);
  const [kinds, setKinds] = useState(types?.chosen ?? []);
  const [allKinds, setAllKinds] = useState<MeetingType[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const failed = (e: unknown) => {
    setError(errorCode(e));
    onChanged();
  };
  const typed = normalize(query);
  const shown = tree.filter((label) => !typed || label.path.toLowerCase().includes(typed));

  const load = () => {
    meetingLabels().then(setTree, () => {});
    if (types) meetingTypes().then(setAllKinds, () => {});
  };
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
  const keepKinds = (next: string[]) =>
    void saving.run(async () => {
      if (!types) return;
      setKinds(next);
      await types.save(next).then(
        () => {
          setError(null);
          load();
          onChanged();
        },
        (e) => {
          setKinds(kinds);
          failed(e);
        },
      );
    });
  const asType = query.trim().replace(/^#/, "");
  const toggleKind = (name: string) =>
    keepKinds(kinds.includes(name) ? kinds.filter((kind) => kind !== name) : [...kinds, name]);
  const toggle = (path: string) => keep(tags.includes(path) ? tags.filter((tag) => tag !== path) : [...tags, path]);
  const add = () => {
    const path = tree.find((label) => label.path.toLowerCase() === typed)?.path ?? typed;
    if (path && !tags.includes(path)) keep([...tags, path]);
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
          {/* As the chip will show it: labels are lowercase paths without "#"; types keep "#" and their case (R3-07). */}
          {t("meetings.labels.create", { name: typed })}
        </Button>
      )}
      {types && asType && !allKinds.some((kind) => kind.name.toLowerCase() === asType.toLowerCase()) && (
        <Button
          className="meetings-text-button"
          pending={saving.pending}
          onClick={() => {
            keepKinds([...kinds, asType]);
            setQuery("");
          }}
        >
          {t("meetingsDirectory.types.create", { name: asType })}
        </Button>
      )}
      {types && <h3 className="meetings-label">{t("meetings.labels.title")}</h3>}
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
      {types && (
        <>
          <h3 className="meetings-label">{t("meetingsDirectory.types.title")}</h3>
          {allKinds.length === 0 && <p className="meetings-data">{t("meetingsDirectory.types.empty")}</p>}
          <ul className="meetings-tree">
            {allKinds
              .filter((kind) => !asType || kind.name.toLowerCase().includes(asType.toLowerCase()))
              .map((kind) => (
                <li key={kind.id} className="meetings-tree-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={kinds.some((name) => name.toLowerCase() === kind.name.toLowerCase())}
                      disabled={saving.pending}

                      onChange={() =>
                        toggleKind(kinds.find((name) => name.toLowerCase() === kind.name.toLowerCase()) ?? kind.name)
                      }
                    />
                    {`#${kind.name}`}
                  </label>
                  <span className="meetings-data">{t("meetings.labels.count", { count: kind.meetings })}</span>
                </li>
              ))}
          </ul>
        </>
      )}
      <button className="meetings-text-button" onClick={() => (dialog.current?.close ? dialog.current.close() : onClose())}>
        {t("meetings.labels.close")}
      </button>
    </dialog>
  );
}
