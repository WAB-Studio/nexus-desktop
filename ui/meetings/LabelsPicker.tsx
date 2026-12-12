import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { meetingLabels, meetingTypes, setMeetingTypes, type LabelNode, type MeetingType } from "../api/meetingDirectory";
import { setMeetingLabels, type PastMeeting } from "../api/meetings";
import "./MeetingsDialogs.css";
import { labelState, normalize } from "./labels";
import { Button } from "../common/Button";
import { Tree } from "../common/Tree";
import { useAction } from "../common/useAction";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The dialog's frame, as Meeting Transcriber's: its title, an error line, the content and Close on the left. */
function Frame(props: { title: string; error: string | null; onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal?.(), []);
  return (
    <dialog ref={dialog} className="meetings-dialog" aria-label={props.title} onClose={props.onClose}>
      <h2>{props.title}</h2>
      {props.error && (
        <p className="meetings-status attention" role="alert">
          {t(`meetings.errors.${props.error}`, { defaultValue: t("meetings.errors.failed") })}
        </p>
      )}
      {props.children}
      <button
        className="meetings-text-button meetings-dialog-close"
        onClick={() => (dialog.current?.close ? dialog.current.close() : props.onClose())}
      >
        {t("meetings.labels.close")}
      </button>
    </dialog>
  );
}

/** The projects tree's rows: a radio when only one can be held. */
function ProjectRows(props: { tree: LabelNode[]; held: string[]; single?: boolean; busy: boolean; onToggle: (path: string) => void }) {
  const { t } = useTranslation();
  return (
    <Tree
      label={t("meetings.labels.title")}
      single={props.single}
      disabled={props.busy}
      onToggle={props.onToggle}
      items={props.tree.map((label) => ({
        value: label.path,
        name: label.name,
        depth: label.depth,
        state: labelState(props.held, label.path),
        count: t("meetings.labels.count", { count: label.meetings }),
      }))}
    />
  );
}

/**
 * A meeting's labels in one dialog, as Meeting Transcriber's: its project (one place in the tree) and its types
 * (`#Demo`, several), each in its own section, under one search that can also name a new project or type.
 */
export function LabelsPicker({ meeting, onChanged, onClose }: { meeting: PastMeeting; onChanged: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [project, setProject] = useState(meeting.labels);
  const [kinds, setKinds] = useState(meeting.types);
  const [tree, setTree] = useState<LabelNode[]>([]);
  const [all, setAll] = useState<MeetingType[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const path = normalize(query);
  const name = query.trim().replace(/^#/, "");

  const load = () => {
    meetingLabels().then(setTree, () => {});
    meetingTypes().then(setAll, () => {});
  };
  useEffect(load, []);

  // One save at a time: each sends the whole list, so the next must start from what this one saved.
  const saving = useAction((call: () => Promise<unknown>) => call());
  const keep = <T,>(set: (value: T) => void, before: T, next: T, save: () => Promise<unknown>) =>
    void saving.run(() => {
      set(next);
      return save().then(
        () => {
          setError(null);
          load();
          onChanged();
        },
        (e) => {
          set(before);
          setError(errorCode(e));
          onChanged();
        },
      );
    });
  const keepProject = (next: string[]) => keep(setProject, project, next, () => setMeetingLabels(meeting.id, next));
  const keepKinds = (next: string[]) => keep(setKinds, kinds, next, () => setMeetingTypes(meeting.id, next));
  const toggleKind = (kind: string) => {
    const held = kinds.find((other) => same(other, kind));
    keepKinds(held ? kinds.filter((other) => other !== held) : [...kinds, kind]);
  };

  const projects = tree.filter((label) => !path || label.path.toLowerCase().includes(path));
  const types = all.filter((kind) => !name || kind.name.toLowerCase().includes(name.toLowerCase()));
  return (
    <Frame title={t("meetings.detail.labels")} error={error} onClose={onClose}>
      <input
        type="search"
        className="meetings-search"
        placeholder={t("meetings.labels.searchBoth")}
        aria-label={t("meetings.labels.searchBoth")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {path && !tree.some((label) => label.path.toLowerCase() === path) && (
        <Button
          className="meetings-text-button"
          pending={saving.pending}
          onClick={() => {
            keepProject([path]);
            setQuery("");
          }}
        >
          {/* As it will show: labels are lowercase paths without "#" (R3-07). */}
          {t("meetings.labels.create", { name: path })}
        </Button>
      )}
      {name && !all.some((kind) => same(kind.name, name)) && (
        <Button
          className="meetings-text-button"
          pending={saving.pending}
          onClick={() => {
            keepKinds([...kinds, name]);
            setQuery("");
          }}
        >
          {t("meetingsDirectory.types.create", { name })}
        </Button>
      )}
      <h3 className="meetings-label">{t("meetings.labels.title")}</h3>
      {tree.length === 0 && <p className="meetings-data">{t("meetings.labels.empty")}</p>}
      <ProjectRows
        tree={projects}
        held={project}
        single
        busy={saving.pending}
        onToggle={(chosen) => keepProject(project.includes(chosen) ? [] : [chosen])}
      />
      <h3 className="meetings-label">{t("meetingsDirectory.types.title")}</h3>
      {all.length === 0 && <p className="meetings-data">{t("meetingsDirectory.types.empty")}</p>}
      <Tree
        label={t("meetingsDirectory.types.title")}
        disabled={saving.pending}
        onToggle={toggleKind}
        items={types.map((kind) => ({
          value: kind.name,
          name: `#${kind.name}`,
          depth: 0,
          state: kinds.some((held) => same(held, kind.name)),
          count: t("meetings.labels.count", { count: kind.meetings }),
        }))}
      />
    </Frame>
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

/** A person's labels (Meetings settings › People and labels): find or name a label, tick it in the project tree. */
export function LabelsDialog({ title, chosen, save, onChanged, onClose }: DialogProps) {
  const { t } = useTranslation();
  const [tags, setTags] = useState(chosen);
  const [tree, setTree] = useState<LabelNode[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const typed = normalize(query);
  const shown = tree.filter((label) => !typed || label.path.toLowerCase().includes(typed));

  const load = () => meetingLabels().then(setTree, () => {});
  useEffect(() => void load(), []);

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
          setError(errorCode(e));
          onChanged();
        },
      );
    });
  const add = () => {
    const path = tree.find((label) => label.path.toLowerCase() === typed)?.path ?? typed;
    if (path && !tags.includes(path)) keep([...tags, path]);
    setQuery("");
  };

  return (
    <Frame title={title} error={error} onClose={onClose}>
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
          {t("meetings.labels.create", { name: typed })}
        </Button>
      )}
      <h3 className="meetings-label">{t("meetings.labels.title")}</h3>
      {tree.length === 0 && <p className="meetings-data">{t("meetings.labels.empty")}</p>}
      <ProjectRows
        tree={shown}
        held={tags}
        busy={saving.pending}
        onToggle={(path) => keep(tags.includes(path) ? tags.filter((tag) => tag !== path) : [...tags, path])}
      />
    </Frame>
  );
}
