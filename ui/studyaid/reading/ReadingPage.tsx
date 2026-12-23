import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { syllabusPart } from "studyaid-client/programs";
import { LoadError } from "../../common/LoadError";
import { Picker } from "../../common/Picker";
import { Skeleton } from "../../common/Skeleton";
import { useCurriculum } from "../curriculum/useCurriculum";
import { useKeyboard } from "../keyboard/useKeyboard";
import { BookBar } from "./BookBar";
import { BookFacts } from "./BookFacts";
import { Reader } from "./Reader";
import "./reading.css";
import { useReading } from "./useReading";

/** What the student reads in the language of a track: its words looked up and saved, and its books. The address keeps the
 * track and the book; a habit in it (`?habit=`) opens the book that counts for it. */
export default function ReadingPage() {
  const { t } = useTranslation("home");
  const [params, setParams] = useSearchParams();
  const curriculum = useCurriculum();
  const reading = useReading();
  const tracks = curriculum.data ? syllabusPart(curriculum.data).tracks.filter(({ targetLanguage }) => targetLanguage) : [];
  const track = tracks.find(({ id }) => id === params.get("track")) ?? tracks[0];
  const books = reading.data?.sources.filter(({ definition }) => definition.track === track?.id) ?? [];
  const habit = params.get("habit");
  const asked = params.get("book");
  const book = books.find(({ id, definition }) => (asked ? id === asked : habit !== null && definition.habitId === habit));
  // The next one to read, until the student says another (a reread); another book or a chapter read says it again.
  const next = book?.next ?? 1;
  const [chapter, setChapter] = useState<number | null>(next);
  const [from, setFrom] = useState({ book: book?.id, next });
  if (from.book !== book?.id || from.next !== next) {
    setFrom({ book: book?.id, next });
    setChapter(next);
  }
  const keyboard = useKeyboard([track?.targetLanguage]);
  const choose = (track: string, book?: string) => setParams({ track, ...(book && { book }) }, { replace: true });
  const failed = [curriculum, reading].find(({ error }) => error);

  return (
    <div className="view reading">
      <div className="view-header">
        <h1>{t("reading.title")}</h1>
        <div className="view-actions">
          {tracks.length > 1 && track && (
            <Picker
              label={t("reading.track")}
              value={track.id}
              choices={tracks.map(({ id, name }) => ({ value: id, label: name }))}
              onChange={(track) => choose(track)}
            />
          )}
          {keyboard.button}
        </div>
      </div>
      {failed && <LoadError message={failed.error!.message} onRetry={() => Promise.all([curriculum.refetch(), reading.refetch()])} />}
      {!failed && !(curriculum.data && reading.data) && <Skeleton shape="cards" count={2} />}
      {curriculum.data && !track && <p className="view-message">{t("reading.noTracks")}</p>}
      {track && reading.data && (
        <>
          <p className="view-message">{t("reading.intro")}</p>
          <BookBar
            key={track.id}
            track={track}
            books={books}
            book={book}
            chapter={chapter}
            onChapter={setChapter}
            onChoose={(book) => choose(track.id, book)}
          />
          <Reader key={`${track.id}/${book?.id ?? ""}`} track={track} book={book} chapter={chapter || undefined} />
          {book && <BookFacts key={book.id} book={book} />}
        </>
      )}
      {keyboard.card}
    </div>
  );
}
