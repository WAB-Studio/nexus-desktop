// What was said with the tutor, with the days it was said on. The oldest conversations also hold reviews, diagrams and
// presses of a hint button that are no longer made.
import { memo, startTransition, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TranscriptEntry } from "studyaid-client/api";
import { Bubble, ChatNote } from "../../chat/Chat";
import { StudentText } from "../../chat/Quotes";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { dayName } from "../../lib/time";
import { Quotable } from "../Quotable";

/** Messages drawn at a time: the latest first, and those before as the student goes up to them. */
const SOME = 20;
/** Their place is a screen away. */
const NEAR = "100% 0%";

const LABELS: Record<string, string> = { diagram_review: "chat.diagramReview", submission: "chat.feedback", close: "chat.sessionClosed" };

/** What shows: not the app's own lines, nor a press of the old hint button. */
export const isSaid = ({ role, kind }: TranscriptEntry) => role !== "app" && kind !== "hint";

/** Its local day, as YYYY-MM-DD. */
const dayOf = (time: string | number) => new Date(time).toLocaleDateString("sv");

export const Conversation = memo(function Conversation({ entries }: { entries: TranscriptEntry[] }) {
  const said = useMemo(() => entries.filter(isSaid), [entries]);
  const [first, setFirst] = useState(Math.max(0, said.length - SOME));
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (first === 0) return;
    const near = new IntersectionObserver(
      ([{ isIntersecting }]) => isIntersecting && startTransition(() => setFirst(Math.max(0, first - SOME))),
      { root: top.current!.closest("[role=log]"), rootMargin: NEAR },
    );
    near.observe(top.current!);
    return () => near.disconnect();
  }, [first]);
  return (
    <>
      {first > 0 && <div ref={top} />}
      {said.slice(first).map((entry, i) => {
        const day = dayOf(entry.ts);
        const before = said[first + i - 1];
        return (
          <Entry key={`${first + i}-${entry.ts}`} entry={entry} day={day === dayOf(before?.ts ?? Date.now()) ? undefined : day} />
        );
      })}
    </>
  );
});

const Entry = memo(function Entry({ entry, day }: { entry: TranscriptEntry; day?: string }) {
  return (
    <>
      {day && (
        <ChatNote>
          <time dateTime={day}>{dayName(day)}</time>
        </ChatNote>
      )}
      {entry.role === "tutor" ? <FromTutor {...entry} /> : <FromStudent {...entry} />}
    </>
  );
});

function FromTutor({ kind, text }: TranscriptEntry) {
  const { t } = useTranslation("exercise");
  const label = LABELS[kind] ?? (kind.endsWith("_review") ? "chat.review" : undefined);
  return (
    <Bubble from="agent" label={label && t(label)}>
      <Quotable label={t("chat.tutorMessage")}>
        <StudyMarkdown text={text} />
      </Quotable>
    </Bubble>
  );
}

function FromStudent({ kind, text, image }: TranscriptEntry) {
  const { t } = useTranslation("exercise");
  if (kind === "message") return <Message text={text} image={!!image} />;
  if (kind === "reflection")
    return (
      <Bubble from="student" label={t("chat.reflection")}>
        {text}
      </Bubble>
    );
  // The rest is what they did, not what they said.
  if (kind !== "diagram") return <ChatNote>{text}</ChatNote>;
  return <ChatNote>{text ? t("chat.diagramSentNote", { note: text }) : t("chat.diagramSent")}</ChatNote>;
}

/** What the student wrote; of its image, only that there was one. */
export function Message({ text, image, live }: { text: string; image: boolean; live?: boolean }) {
  const { t } = useTranslation("exercise");
  return (
    <Bubble from="student" label={image || !text ? t("chat.image") : undefined} live={live}>
      {text && <StudentText text={text} />}
    </Bubble>
  );
}
