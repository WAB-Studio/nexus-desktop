import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import meetingsLogo from "../assets/logos/meetings.svg";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import {
  answerMeetingPrompt,
  fitMeetingPrompt,
  meetingPrompts,
  onMeetingsChanged,
  type MeetingAnswer,
  type MeetingPrompt,
} from "../api/meetings";
import { isoStamp, useNow } from "./live";
import "./Prompt.css";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import { Notification, useShown, type Recording } from "./Notification";
import { Icon } from "../common/Icon";

/** RF-27: how long "Record this meeting?" waits before the core answers "Not now"; its countdown bar shows it. */
const ASK_FOR_MS = 30_000;

const answers: Record<"record" | "recover", [MeetingAnswer, MeetingAnswer]> = {
  record: ["record", "not_now"],
  recover: ["keep", "discard"],
};

/**
 * The meeting prompt window, cards stacked at the bottom right as notifications, the newest on top: nothing is
 * recorded until "Record" is clicked (RF-27), and each recording has its notification while the main window is
 * minimized or closed (RF-28). Once a recording ends its card goes: its processing shows in the Meetings view.
 */
export function Prompt() {
  const { t } = useTranslation();
  const [prompts, setPrompts] = useState<MeetingPrompt[]>([]);
  const [failed, setFailed] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const shown = useShown();
  const recording = useNow()
    .filter((m): m is Recording => m.stage.kind === "recording" && shown.includes(m.id))
    .sort((a, b) => b.stage.started_at_ms - a.stage.started_at_ms);

  useEffect(() => {
    meetingPrompts().then(setPrompts, () => setFailed(true));
    const unlisten = onMeetingsChanged(setPrompts);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  useEffect(() => {
    const element = list.current!;
    const observer = new ResizeObserver(() => fitMeetingPrompt(element.offsetHeight).catch(() => {}));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <main className="meeting-prompts theme-meetings">
      <div ref={list} className="meeting-prompts-list">
        {failed && (
          <p className="meeting-prompt-detail" role="alert">
            {t("meetings.errors.failed")}
          </p>
        )}
        {prompts.map((prompt) => (
          <AskPrompt key={prompt.id} prompt={prompt} />
        ))}
        {recording.map((meeting) => (
          <Notification key={meeting.id} meeting={meeting} />
        ))}
      </div>
    </main>
  );
}

/** One "Record this meeting?" or "Keep this recording?", as the redesign draws it: the owl, the question in the display
 * serif, the app and the meeting's title, and two equal buttons; the first has a close button, "Not now". */
function AskPrompt({ prompt }: { prompt: MeetingPrompt }) {
  const { t } = useTranslation();
  const [main, other] = answers[prompt.kind];
  // RF-27: an unanswered "Record this meeting?" goes by itself after 30 s; the core times it.
  const asking = prompt.kind === "record";
  // RF-27, RF-28: a Record that fails (the source or the disk) must say so, or it looks like it records.
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<MeetingAnswer | null>(null);
  // One answer at a time: Record twice would start it twice.
  const answering = useAction((choice: MeetingAnswer) => {
    setError(null);
    setChosen(choice);
    return answerMeetingPrompt(prompt.id, choice).catch((e) => setError(errorCode(e)));
  });
  const answer = (choice: MeetingAnswer) => void answering.run(choice);

  const app = t(`meetings.apps.${prompt.app}`);
  const title = meetingTitle(prompt.title, [app, prompt.app]);
  const detail =
    prompt.kind === "recover"
      ? `${app} · ${isoStamp(prompt.started_at_ms)}`
      : title
        ? t("meetings.promptTitle", { app, title })
        : app;
  return (
    <section className={asking ? "meeting-prompt meeting-ask asking" : "meeting-prompt meeting-ask"}>
      <div className="meeting-ask-head">
        <img className="meeting-ask-logo" src={meetingsLogo} alt="" />
        <div className="meeting-ask-text">
          <h1 className="meeting-ask-question">{t(`meetings.question.${prompt.kind}`)}</h1>
          <p className="meeting-ask-detail">{detail}</p>
        </div>
        {asking && (
          <button
            className="meeting-prompt-close"
            aria-label={t("meetings.answer.close")}
            title={t("meetings.answer.close")}
            onClick={() => answer("not_now")}
          >
            <Icon svg={dismissIcon} small />
          </button>
        )}
      </div>
      {error && (
        <p className="meeting-prompt-detail" role="alert">
          {t(`meetings.errors.${error}`, { defaultValue: t("meetings.errors.failed") })}
        </p>
      )}
      <div className="meeting-prompt-actions">
        <Button
          className="primary"
          disabled={answering.pending}
          pending={answering.pending && chosen === main}
          onClick={() => answer(main)}
        >
          {t(`meetings.answer.${main}`)}
        </Button>
        <Button disabled={answering.pending} pending={answering.pending && chosen === other} onClick={() => answer(other)}>
          {t(`meetings.answer.${other}`)}
        </Button>

      </div>
      {/* The time left before it closes on its own as "Not now". */}
      {asking && (
        <div className="meeting-prompt-timer" aria-hidden>
          <span style={{ "--ask-for": `${ASK_FOR_MS}ms` } as CSSProperties} />
        </div>
      )}
    </section>
  );
}

/** The meeting's own title from the call's window title ("Weekly review | Microsoft Teams" → "Weekly review"): the
 * parts naming the app are left out; `null` when nothing else is left (a plain "Discord" window). */
function meetingTitle(windowTitle: string, appNames: string[]): string | null {
  const names = appNames.map((name) => name.toLowerCase());
  const parts = windowTitle
    .split(/\s+[|–-]\s+/)
    .map((part) => part.trim())
    .filter((part) => {
      const lower = part.toLowerCase();
      return lower && !names.some((name) => lower.includes(name) || name.includes(lower));
    });
  return parts.length ? parts.join(" · ") : null;
}
