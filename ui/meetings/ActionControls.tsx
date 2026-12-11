import { useState } from "react";
import { useTranslation } from "react-i18next";
import { setMeetingAction, type ActionState, type PastMeeting } from "../api/meetings";
import { DateField } from "../common/DateField";
import { formatDay } from "../common/dates";
import { Picker } from "../common/Picker";
import { Saving } from "../common/Button";
import { useAction } from "../common/useAction";

const STATES: ActionState[] = ["open", "done", "dropped"];

interface Props {
  meeting: PastMeeting;
  index: number;
  run: (call: () => Promise<unknown>, then?: () => void) => Promise<unknown>;
  onChanged: () => void;
}

/** Under a pending item: whether it is open, done or dropped, whose it is (among the meeting's people) and by
 * when. One quiet line ("Open · Nobody · No date") until pressed, so an item isn't three rows of pickers (R5-12). */
export function ActionControls({ meeting, index, run, onChanged }: Props) {
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState(false);
  // The due day typed or picked, until it is saved; null while untouched.
  const [due, setDue] = useState<string | null>(null);
  // One change at a time: each sends the whole item, so the next starts from what this one saved.
  const saving = useAction((call: () => Promise<unknown>) => run(call, onChanged));
  const progress = meeting.action_progress[index];
  const action = meeting.actions[index];
  if (!progress || !action) return null;
  const saveDue = () => {
    if (due !== null && due !== (action.due_date ?? "")) save({ due_date: due || null });
  };
  const people = [...new Set([...Object.values(meeting.voices), progress.owner].filter(Boolean) as string[])].sort();
  const save = (change: Partial<{ state: ActionState; owner: string | null; due_date: string | null }>) =>
    void saving.run(() =>
      setMeetingAction(meeting.id, progress.ordinal, {
        state: progress.state,
        owner: progress.owner,
        due_date: action.due_date,
        ...change,
      }),
    );

  if (!editing)
    return (
      <button
        className="meetings-text-button meetings-action-line"
        aria-expanded={false}
        title={t("meetings.action.edit")}
        onClick={() => setEditing(true)}
      >
        {[
          t(`meetings.action.${progress.state}`),
          progress.owner ?? t("meetings.action.nobody"),
          action.due_date ? formatDay(action.due_date, i18n.language) : t("meetings.action.noDate"),
        ].join(" · ")}
      </button>
    );
  return (
    <span className="meetings-action-controls">
      <Picker
        label={t("meetings.action.state")}
        value={progress.state}
        disabled={saving.pending}
        onChange={(value) => save({ state: value as ActionState })}
        choices={STATES.map((state) => ({ value: state, label: t(`meetings.action.${state}`) }))}
      />
      <Picker
        label={t("meetings.action.owner")}
        value={progress.owner ?? ""}
        disabled={saving.pending}
        onChange={(value) => save({ owner: value || null })}
        choices={[{ value: "", label: t("meetings.action.nobody") }, ...people.map((name) => ({ value: name, label: name }))]}
      />
      {/* Saved on leaving the field or on Enter, not on each valid keystroke ("03/12/20" on the way to 2026). */}
      <span
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) saveDue();
        }}
      >
        <DateField
          label={t("meetings.action.due")}
          value={action.due_date ?? ""}
          optional
          disabled={saving.pending}
          onChange={setDue}
          onEnter={saveDue}
        />
      </span>
      {saving.pending && <Saving />}

    </span>
  );
}
