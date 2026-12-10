import { useTranslation } from "react-i18next";
import { setMeetingAction, type ActionState, type PastMeeting } from "../api/meetings";

const STATES: ActionState[] = ["open", "done", "dropped"];

interface Props {
  meeting: PastMeeting;
  index: number;
  run: (call: () => Promise<unknown>, then?: () => void) => void;
  onChanged: () => void;
}

/** Under a pending item: whether it is open, done or dropped, whose it is (among the meeting's people) and by
 * when. */
export function ActionControls({ meeting, index, run, onChanged }: Props) {
  const { t } = useTranslation();
  const progress = meeting.action_progress[index];
  const action = meeting.actions[index];
  if (!progress || !action) return null;
  const people = [...new Set([...Object.values(meeting.voices), progress.owner].filter(Boolean) as string[])].sort();
  const save = (change: Partial<{ state: ActionState; owner: string | null; due_date: string | null }>) =>
    run(
      () =>
        setMeetingAction(meeting.id, progress.ordinal, {
          state: progress.state,
          owner: progress.owner,
          due_date: action.due_date,
          ...change,
        }),
      onChanged,
    );

  return (
    <span className="meetings-action-controls">
      <select
        className="meetings-select"
        aria-label={t("meetings.action.state")}
        value={progress.state}
        onChange={(event) => save({ state: event.target.value as ActionState })}
      >
        {STATES.map((state) => (
          <option key={state} value={state}>
            {t(`meetings.action.${state}`)}
          </option>
        ))}
      </select>
      <select
        className="meetings-select"
        aria-label={t("meetings.action.owner")}
        value={progress.owner ?? ""}
        onChange={(event) => save({ owner: event.target.value || null })}
      >
        <option value="">{t("meetings.action.nobody")}</option>
        {people.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <input
        type="date"
        className="meetings-select"
        aria-label={t("meetings.action.due")}
        value={action.due_date ?? ""}
        onChange={(event) => save({ due_date: event.target.value || null })}
      />
    </span>
  );
}
