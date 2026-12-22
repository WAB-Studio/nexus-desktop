import { useEffect, useRef, type ReactNode } from "react";
import { StudyMarkdown } from "../common/StudyMarkdown";
import { stripMarks } from "../lib/tutorMarks";
import "./chat.css";
import { Steps } from "./Steps";
import type { Turn } from "./useTurn";

/** The messages of a chat with an agent. It goes to its end each time `follow` changes: what was said so far. */
export function ChatLog({ label, follow, children }: { label: string; follow: string; children: ReactNode }) {
  const log = useRef<HTMLDivElement>(null);
  const seen = useRef<string>(undefined);
  useEffect(() => {
    // Shown again after it was hidden, it stays where it was.
    if (seen.current === follow) return;
    seen.current = follow;
    log.current!.scrollTop = log.current!.scrollHeight;
  }, [follow]);
  return (
    <div ref={log} className="study-chat-log" role="log" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

/** One message. */
export function Bubble(props: {
  from: "student" | "agent";
  /** What kind of message it is. */
  label?: string;
  /** Of the turn that runs: it comes in moving, and is read aloud only once it is whole, from the transcript. */
  live?: boolean;
  children: ReactNode;
}) {
  const { from, label, live, children } = props;
  return (
    <div className={`study-bubble study-bubble-${from}${live ? " rise" : ""}`} aria-live={live ? "off" : undefined}>
      {label && <p className="study-bubble-label">{label}</p>}
      {children}
    </div>
  );
}

/** What the app or the student did, between the messages. */
export const ChatNote = ({ children }: { children: ReactNode }) => <p className="study-chat-note rise">{children}</p>;

/** The agent's answer while it is written: what it does, then its words. */
export function LiveReply({ turn, waiting }: { turn: Omit<Turn, "sent">; waiting?: string }) {
  const { text, steps, startedAt } = turn;
  const said = stripMarks(text).trim() !== "";
  // A step after some text: the agent is at work again.
  const working = steps.length > 0 && steps.at(-1)!.endedAt === undefined;
  return (
    <Bubble from="agent" live>
      <Steps steps={steps} startedAt={startedAt} replying={said && !working} waiting={waiting} />
      {said && <StudyMarkdown text={text} />}
    </Bubble>
  );
}
