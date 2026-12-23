import checkIcon from "@fluentui/svg-icons/icons/checkmark_16_regular.svg?raw";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Track } from "studyaid-client/api";
import { MAX_SOURCE_CHAPTERS, type SourceView } from "studyaid-client/reading";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { NumberField } from "../../common/NumberField";
import { Picker } from "../../common/Picker";
import { useConfirm } from "../../common/useConfirm";
import { ActionError } from "../common/ActionError";
import { api } from "../data/client";
import { BookForm, NO_BOOK, type BookDraft } from "./BookForm";
import { useDraft, useReadingWrite } from "./useReading";

/** The book being read, or none (a loose sentence); adding one, and «Chapter read», the only thing that checks its
 * habit. */
export function BookBar(props: {
  track: Track;
  books: SourceView[];
  book?: SourceView;
  /** As `NumberField` gives it. */
  chapter: number | null;
  onChapter: (chapter: number | null) => void;
  onChoose: (id: string) => void;
}) {
  const { track, books, book, chapter, onChoose } = props;
  const { t } = useTranslation("home");
  const id = useId();
  const write = useReadingWrite();
  const { ask, dialog } = useConfirm();
  const [draft, setDraft] = useDraft<BookDraft>("book", track.id);
  const [done, setDone] = useState<number | null>(null);
  const picker = useRef<HTMLButtonElement>(null);
  // What was pressed goes: the focus is on the book there is now.
  const choose = (id: string) => {
    onChoose(id);
    picker.current?.focus();
  };
  const read = () => {
    if (!book || !chapter || write.isPending) return;
    write.mutateAsync(() => api.readChapter(book.id, chapter)).then(() => setDone(chapter), () => {});
  };

  return (
    <section className="panel reading-book">
      {dialog}
      <div className="reading-book-row">
        <div className="reading-field">
          <label htmlFor={`${id}-book`}>{t("reading.book")}</label>
          <div className="reading-pick">
            <Picker
              id={`${id}-book`}
              buttonRef={picker}
              label={t("reading.book")}
              value={book?.id ?? ""}
              choices={[{ value: "", label: t("reading.noBook") }, ...books.map(({ id, definition }) => ({ value: id, label: definition.title }))]}
              onChange={onChoose}
            />
          </div>
        </div>
        {book && (
          <form
            className="reading-chapter"
            onSubmit={(event) => {
              event.preventDefault();
              read();
            }}
          >
            <div className="reading-field">
              <label htmlFor={`${id}-chapter`}>{t("reading.chapter")}</label>
              <NumberField
                id={`${id}-chapter`}
                min={1}
                max={MAX_SOURCE_CHAPTERS}
                value={chapter}
                onChange={(chapter) => {
                  props.onChapter(chapter);
                  setDone(null);
                }}
              />
            </div>
            <Button type="submit" className="button button-small" disabled={!chapter} pending={write.isPending}>
              <Icon svg={checkIcon} small />
              {t("reading.chapterRead")}
            </Button>
          </form>
        )}
        <div className="row-actions">
          {!draft && (
            <Button className="button button-small button-ghost" onClick={() => setDraft(NO_BOOK)}>
              {t("reading.addBook")}
            </Button>
          )}
          {book && (
            <Button
              className="button button-small button-ghost"
              disabled={write.isPending}
              onClick={() =>
                ask({
                  title: t("reading.retireTitle"),
                  description: t("reading.retireDescription", { title: book.definition.title }),
                  confirm: t("reading.retire"),
                  onConfirm: () => write.mutateAsync(() => api.retireSource(book.id)).then(() => choose(""), () => {}),
                })
              }
            >
              {t("reading.retire")}
            </Button>
          )}
        </div>
      </div>
      {done !== null && (
        <p role="status" className="word-quiet rise">
          {t("reading.chapterDone", { chapter: done })}
        </p>
      )}
      {write.error && (
        <ActionError>{write.error.message}</ActionError>
      )}
      {draft && (
        <BookForm
          track={track}
          draft={draft}
          onDraft={setDraft}
          busy={write.isPending}
          onCancel={() => {
            setDraft(null);
            picker.current!.focus();
          }}
          onAdd={(definition) =>
            write
              .mutateAsync(() => api.addSource(definition))
              .then(
                ({ sources }) => {
                  setDraft(null);
                  // The newest is the last.
                  choose(sources.at(-1)!.id);
                },
                () => {},
              )
          }
        />
      )}
    </section>
  );
}
