import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { askMeeting, type LiveAnswer, type LiveLine, type Speaker } from "../../api/meetingCopilot";
import { CaptionText } from "../CaptionText";
import { useCaptions } from "../live";
import "./LivePanel.css";
import { useLive } from "./useLive";
import { Button } from "../../common/Button";
import { useAction } from "../../common/useAction";

/** Lines this close to the bottom still count as "at the bottom": new ones scroll into view. */
const STICKY_PX = 24;

/**
 * A recording's "Live" panel (RF-30, RF-44): its own transcript as it is said, who said each line and when (the time
 * copies the line), the lines that asked me something marked, Claude's answers under it, and a field to ask Claude
 * about the meeting. It follows the newest line unless the person scrolled up.
 */
export function LivePanel({ id }: { id: string }) {
  const { t } = useTranslation();
  const live = useLive(id);
  const caption = useCaptions().find((c) => c.id === id);
  const box = useRef<HTMLDivElement>(null);
  const sticky = useRef(true);
  useLayoutEffect(() => {
    if (sticky.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [live]);
  const onScroll = () => {
    const el = box.current;
    if (el) sticky.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_PX;
  };
  const empty = !live || (live.lines.length === 0 && live.partials.length === 0);

  return (
    <div className="recording-live">
      <span className="recording-live-head">
        <span className="meeting-dot" aria-hidden />
        {t("meetings.recorder.live")}
      </span>
      <div
        ref={box}
        onScroll={onScroll}
        className="meetings-captions copilot-lines"
        role="log"
        aria-live="polite"
        aria-label={t("meetings.captions.title")}
      >
        {empty || caption?.trouble ? (
          <CaptionText caption={caption} />
        ) : (
          <>
            {live.lines.map((line) => (
              <Said key={line.seq} line={line} />
            ))}
            {live.partials.map((partial) => (
              <p key={partial.speaker} className="copilot-line partial">
                <span className="copilot-stamp">{stamp(partial.at_ms)}</span>
                <Who speaker={partial.speaker} voice={partial.voice} />
                {partial.text}
              </p>
            ))}
          </>
        )}
      </div>
      {live?.answers.map((answer) => <AnswerCard key={answer.id} answer={answer} />)}
      {live && <Ask id={id} />}
    </div>
  );
}

function Said({ line }: { line: LiveLine }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard
      .writeText(`[${stamp(line.at_ms)}] ${who(t, line.speaker, line.voice)}: ${line.text}`)
      .then(() => setCopied(true), () => {});
  return (
    <p className={`copilot-line${line.question ? " question" : ""}`}>
      <button
        type="button"
        className="copilot-stamp"
        aria-label={t(copied ? "meetingCopilot.copied" : "meetingCopilot.copy")}
        title={t(copied ? "meetingCopilot.copied" : "meetingCopilot.copy")}
        onClick={copy}
        onBlur={() => setCopied(false)}
      >
        {stamp(line.at_ms)}
      </button>
      <Who speaker={line.speaker} voice={line.voice} />
      {line.text}
      {line.question && <span className="copilot-flag">{t("meetingCopilot.asked")}</span>}
    </p>
  );
}

/** "You", "Others", or one of the others told apart by Deepgram ("Speaker 2"). */
function who(t: TFunction, speaker: Speaker, voice: number | null): string {
  return speaker === "others" && voice !== null
    ? t("meetingCopilot.voice", { n: voice + 1 })
    : t(`meetingCopilot.speaker.${speaker}`);
}

function Who({ speaker, voice }: { speaker: Speaker; voice: number | null }) {
  const { t } = useTranslation();
  return <span className={`copilot-speaker ${speaker}`}>{who(t, speaker, voice)}</span>;
}

export function AnswerCard({ answer }: { answer: LiveAnswer }) {
  const { t } = useTranslation();
  const title = answer.line === null ? "meetingCopilot.answer" : "meetingCopilot.suggested";
  return (
    <section className="copilot-answer" aria-label={t(title)} aria-busy={!answer.done}>
      <p className="copilot-answer-head">
        {t(title)} · <q>{answer.question}</q>
      </p>
      {answer.failed ? (
        <p className="copilot-answer-failed" role="alert">
          {t("meetingCopilot.failed")}
        </p>
      ) : (
        <p>{answer.text || t("meetingCopilot.thinking")}</p>
      )}
    </section>
  );
}

export function Ask({ id }: { id: string }) {
  const { t } = useTranslation();
  const [question, setQuestion] = useState("");
  const [failed, setFailed] = useState(false);
  const typed = question.trim();
  // Until the question is sent; its answer then streams into its own card.
  const asking = useAction((text: string) => {
    setFailed(false);
    return askMeeting(id, text).then(() => setQuestion(""), () => setFailed(true));
  });
  return (
    <form
      className="copilot-ask"
      onSubmit={(event) => {
        event.preventDefault();
        if (typed) void asking.run(typed);
      }}
    >
      <input
        className="copilot-ask-input"
        value={question}
        placeholder={t("meetingCopilot.askPlaceholder")}
        aria-label={t("meetingCopilot.ask")}
        onChange={(event) => setQuestion(event.target.value)}
      />
      <Button type="submit" className="owl-button outline" disabled={!typed} pending={asking.pending}>
        {t("meetingCopilot.ask")}
      </Button>

      {failed && (
        <p className="copilot-answer-failed" role="alert">
          {t("meetingCopilot.failed")}
        </p>
      )}
    </form>
  );
}

/** `mm:ss` of recorded time, as the line's button shows it. */
function stamp(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
