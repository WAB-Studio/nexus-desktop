import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { Track } from "studyaid-client/api";
import { MAX_SOURCE_CHAPTERS, MAX_SOURCE_TITLE, type SourceDefinition } from "studyaid-client/reading";
import { Button } from "../../common/Button";
import { NumberField } from "../../common/NumberField";
import { Picker } from "../../common/Picker";
import { TextField } from "../../common/TextBox";
import { useHabits } from "../habits/useHabits";

export interface BookDraft {
  title: string;
  author: string;
  chapters: number | null;
  /** `null` until it is chosen: then it is the track's habit, when it has only one. */
  habit: string | null;
}
export const NO_BOOK: BookDraft = { title: "", author: "", chapters: null, habit: null };

export function BookForm(props: {
  track: Track;
  draft: BookDraft;
  onDraft: (draft: BookDraft) => void;
  busy: boolean;
  onAdd: (definition: SourceDefinition) => void;
  onCancel: () => void;
}) {
  const { track, draft, busy } = props;
  const { t } = useTranslation("home");
  const id = useId();
  const habits = useHabits().data?.habits.filter(({ definition }) => definition.track === track.id) ?? [];
  const habitId = draft.habit ?? (habits.length === 1 ? habits[0].id : "");
  const title = draft.title.trim();
  const author = draft.author.trim();
  const { chapters } = draft;
  const ready = title !== "" && !Number.isNaN(chapters);
  const change = (next: Partial<BookDraft>) => props.onDraft({ ...draft, ...next });

  return (
    <form
      className="reading-form rise"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !busy)
          props.onAdd({ title, track: track.id, ...(author && { author }), ...(chapters && { chapters }), ...(habitId && { habitId }) });
      }}
    >
      <div className="reading-field">
        <label htmlFor={`${id}-title`}>{t("reading.form.title")}</label>
        <TextField id={`${id}-title`} autoFocus maxLength={MAX_SOURCE_TITLE} value={draft.title} onChange={(event) => change({ title: event.target.value })} />
      </div>
      <div className="reading-field">
        <label htmlFor={`${id}-author`}>{t("reading.form.author")}</label>
        <TextField id={`${id}-author`} maxLength={MAX_SOURCE_TITLE} value={draft.author} onChange={(event) => change({ author: event.target.value })} />
      </div>
      <div className="reading-field">
        <label htmlFor={`${id}-chapters`}>{t("reading.form.chapters")}</label>
        <NumberField id={`${id}-chapters`} min={1} max={MAX_SOURCE_CHAPTERS} value={chapters} onChange={(chapters) => change({ chapters })} />
      </div>
      {habits.length > 0 && (
        <div className="reading-field">
          <label htmlFor={`${id}-habit`}>{t("reading.form.habit")}</label>
          <div className="reading-pick">
            <Picker
              id={`${id}-habit`}
              label={t("reading.form.habit")}
              describedBy={`${id}-hint`}
              value={habitId}
              choices={[{ value: "", label: t("reading.form.noHabit") }, ...habits.map(({ id, definition }) => ({ value: id, label: definition.name }))]}
              onChange={(habit) => change({ habit })}
            />
          </div>
          <p id={`${id}-hint`} className="word-quiet">
            {t("reading.form.habitHint")}
          </p>
        </div>
      )}
      <div className="row-actions">
        <Button type="submit" className="button button-small button-primary" disabled={!ready} pending={busy}>
          {t("reading.form.add")}
        </Button>
        <Button className="button button-small button-ghost" onClick={props.onCancel}>
          {t("reading.cancel")}
        </Button>
      </div>
    </form>
  );
}
