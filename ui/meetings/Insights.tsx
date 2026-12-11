import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Evidence, PastMeeting } from "../api/meetings";
import type { Line } from "./entries";
import { clock } from "./live";
import { useSpeaker, WithVoices } from "./Transcript";
import "./Detail.css";

/** Turns shown on each side of the one an item cites, as Meeting Transcriber unfolds them. */
const AROUND = 2;

/** Transcribed again after the summary shown was written: its citations name turns of the old transcript. */
export const isStale = (meeting: PastMeeting) =>
  !!meeting.summarised && !!meeting.transcribed && meeting.summarised.at_ms < meeting.transcribed.at_ms;

/** Every moment an item cites, for the player's tick marks; none while the summary is stale. */
export const marks = (meeting: PastMeeting) =>
  isStale(meeting)
    ? []
    : [...meeting.decisions, ...meeting.actions, ...meeting.open_questions].map((item) => item.evidence.start_ms);

interface Props {
  meeting: PastMeeting;
  lines: Line[] | null | undefined;
  /** Absent without audio: the chip only unfolds what was said around it. */
  onSeek?: (ms: number) => void;
  /** Extra controls under an action item (its state, owner and date). */
  action?: (index: number) => ReactNode;
}

/** What was decided, what is pending and what was left open, stacked inside the summary card, each with the moment
 * it was said. */
export function Insights({ meeting, lines, onSeek, action }: Props) {
  const { t } = useTranslation();
  const speaker = useSpeaker(meeting.voices);
  // Stale: the text only, so nothing seeks to a moment of the old transcript.
  const stale = isStale(meeting);
  const sections: { key: string; items: { says: string; evidence: Evidence; due?: string | null }[] }[] = [
    { key: "decided", items: meeting.decisions.map((d) => ({ says: d.statement, evidence: d.evidence })) },
    {
      key: "pending",
      items: meeting.actions.map((a) => ({ says: a.statement, evidence: a.evidence, due: a.due_date })),
    },
    { key: "questions", items: meeting.open_questions.map((q) => ({ says: q.question, evidence: q.evidence })) },
  ];
  return (
    <>
      {sections
        .filter((section) => section.items.length > 0)
        .map((section) => (
          <section key={section.key} id={`meeting-${section.key}`} className="meetings-sum-section">
            <h3>
              {t(`meetings.detail.${section.key}`)} <span className="meetings-count">{section.items.length}</span>
            </h3>
            <ul className="meetings-items">
              {section.items.map((item, index) => (
                <Item
                  key={index}
                  evidence={item.evidence}
                  lines={lines}
                  onSeek={onSeek}
                  speaker={speaker}
                  stale={stale}
                  settled={section.key === "pending" && (meeting.action_progress[index]?.state ?? "open") !== "open"}
                >
                  <span className="meetings-said">
                    <WithVoices text={item.says} names={meeting.voices} />
                  </span>
                  {/* MT prints no speaker under an item: its time chip leads to who said it (R6-21). */}
                  {item.due && <span className="meetings-data">{t("meetings.detail.by", { when: item.due })}</span>}
                  {section.key === "pending" && action?.(index)}
                </Item>
              ))}
            </ul>
          </section>
        ))}
    </>
  );
}

function Item(props: {
  evidence: Evidence;
  lines: Line[] | null | undefined;
  onSeek?: (ms: number) => void;
  speaker: (voice: string) => string;
  /** A done or dropped action item. */
  settled?: boolean;
  /** The summary is older than the transcript: no time chip. */
  stale: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { evidence, lines } = props;
  const around = (lines ?? []).filter((line) => Math.abs(line.ordinal - evidence.utterance_ordinal) <= AROUND);
  return (
    <li className={props.settled ? "settled" : undefined}>
      <span className="meetings-item-head">
        <span className="meetings-item-text">{props.children}</span>
        {!props.stale && (
          <button
            className="meetings-time-chip"
            aria-label={t("meetings.detail.whereSaid", { at: clock(evidence.start_ms) })}
            aria-expanded={open}
            onClick={() => {
              props.onSeek?.(evidence.start_ms);
              setOpen(!open);
            }}
          >
            {clock(evidence.start_ms)}
          </button>
        )}
      </span>
      {open && !props.stale && (
        <div className="meetings-around">
          {around.length > 0 ? (
            around.map((line) => (
              <p key={line.ordinal} className={line.ordinal === evidence.utterance_ordinal ? "cited" : undefined}>
                <span className="meetings-data">{`${props.speaker(line.speaker)} · ${line.at}`}</span>
                <span className="meetings-said">{line.text}</span>
              </p>
            ))
          ) : (
            <p className="meetings-said">{`“${evidence.quoted_text}”`}</p>
          )}
        </div>
      )}
    </li>
  );
}
