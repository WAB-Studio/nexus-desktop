import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { meetingTypes, setMeetingTypes, type MeetingType } from "../api/meetingDirectory";
import type { PastMeeting } from "../api/meetings";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import "./MeetingsDialogs.css";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A meeting's tags (Meeting Transcriber's types, `#Demo`): one flat list, apart from its label. */
export function TagsDialog({ meeting, onChanged, onClose }: { meeting: PastMeeting; onChanged: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [kinds, setKinds] = useState(meeting.types);
  const [all, setAll] = useState<MeetingType[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const typed = query.trim().replace(/^#/, "");

  const load = () => meetingTypes().then(setAll, () => {});
  useEffect(() => {
    dialog.current?.showModal?.();
    load();
  }, []);

  // One save at a time: each sends the whole list, so the next must start from what this one saved.
  const saving = useAction((call: () => Promise<unknown>) => call());
  const keep = (next: string[]) =>
    void saving.run(() => {
      setKinds(next);
      return setMeetingTypes(meeting.id, next).then(
        () => {
          setError(null);
          load();
          onChanged();
        },
        (e) => {
          setKinds(kinds);
          setError(errorCode(e));
          onChanged();
        },
      );
    });
  const toggle = (name: string) => {
    const held = kinds.find((kind) => same(kind, name));
    keep(held ? kinds.filter((kind) => kind !== held) : [...kinds, name]);
  };

  return (
    <dialog ref={dialog} className="meetings-dialog" aria-label={t("meetings.tags.title")} onClose={onClose}>
      <h2>{t("meetings.tags.title")}</h2>
      {error && (
        <p className="meetings-status attention" role="alert">
          {t(`meetings.errors.${error}`, { defaultValue: t("meetings.errors.failed") })}
        </p>
      )}
      <input
        type="search"
        className="meetings-search"
        placeholder={t("meetings.tags.search")}
        aria-label={t("meetings.tags.search")}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {typed && !all.some((kind) => same(kind.name, typed)) && (
        <Button
          className="meetings-text-button"
          pending={saving.pending}
          onClick={() => {
            keep([...kinds, typed]);
            setQuery("");
          }}
        >
          {t("meetingsDirectory.types.create", { name: typed })}
        </Button>
      )}
      {all.length === 0 && <p className="meetings-data">{t("meetingsDirectory.types.empty")}</p>}
      <ul className="meetings-tree">
        {all
          .filter((kind) => !typed || kind.name.toLowerCase().includes(typed.toLowerCase()))
          .map((kind) => (
            <li key={kind.id} className="meetings-tree-row">
              <label>
                <input
                  type="checkbox"
                  checked={kinds.some((name) => same(name, kind.name))}
                  disabled={saving.pending}
                  onChange={() => toggle(kind.name)}
                />
                {`#${kind.name}`}
              </label>
              <span className="meetings-data">{t("meetings.labels.count", { count: kind.meetings })}</span>
            </li>
          ))}
      </ul>
      <button className="meetings-text-button" onClick={() => (dialog.current?.close ? dialog.current.close() : onClose())}>
        {t("meetings.labels.close")}
      </button>
    </dialog>
  );
}
