import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  answerMeetingPrompt,
  fitMeetingPrompt,
  meetingPrompts,
  onMeetingsChanged,
  type MeetingAnswer,
  type MeetingPrompt,
} from "../api/meetings";
import { Captions } from "./Captions";
import { stamp } from "./live";
import "./Prompt.css";
import { ServerPrompt } from "./ServerPrompt";
import { Status } from "./Status";

/** RF-27: an unanswered "Record this meeting?" goes by itself, as "Not now". */
const ASK_FOR_MS = 30_000;

const answers: Record<"record" | "recover", [MeetingAnswer, MeetingAnswer]> = {
  record: ["record", "not_now"],
  recover: ["keep", "discard"],
};

/**
 * The meeting prompt window: nothing is recorded until "Record" is clicked (RF-27). It also asks
 * for the Discord server when a call ends (RF-31), shows what records and lets it stop (RF-28),
 * and shows the live captions (RF-30).
 */
export function Prompt() {
  const [prompts, setPrompts] = useState<MeetingPrompt[]>([]);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    meetingPrompts().then(setPrompts);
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
        {prompts.map((prompt) => {
          if (prompt.kind === "server") return <ServerPrompt key={prompt.id} prompt={prompt} />;
          return <AskPrompt key={prompt.id} prompt={prompt} />;
        })}
        <Status />
        <Captions />
      </div>
    </main>
  );
}

/** One "Record this meeting?" or "Keep this recording?"; the first has a close button and a timeout, both "Not now". */
function AskPrompt({ prompt }: { prompt: Extract<MeetingPrompt, { kind: "record" | "recover" }> }) {
  const { t } = useTranslation();
  const [main, other] = answers[prompt.kind];
  const asking = prompt.kind === "record";
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => answerMeetingPrompt(prompt.id, "not_now").catch(() => {}), ASK_FOR_MS);
    return () => clearTimeout(timer);
  }, [asking, prompt.id]);

  return (
    <section className="meeting-prompt">
      <p className="meeting-prompt-question">
        {t(`meetings.question.${prompt.kind}`)}
        {asking && (
          <button
            className="meeting-prompt-close"
            aria-label={t("meetings.answer.close")}
            title={t("meetings.answer.close")}
            onClick={() => answerMeetingPrompt(prompt.id, "not_now")}
          >
            <span aria-hidden dangerouslySetInnerHTML={{ __html: dismissIcon }} />
          </button>
        )}
      </p>
      <p className="meeting-prompt-detail">
        {t(`meetings.apps.${prompt.app}`)}
        {prompt.kind === "recover" && ` · ${stamp(prompt.started_at_ms)}`}
      </p>
      <div className="meeting-prompt-actions">
        <button className="primary" onClick={() => answerMeetingPrompt(prompt.id, main)}>
          {t(`meetings.answer.${main}`)}
        </button>
        <button onClick={() => answerMeetingPrompt(prompt.id, other)}>{t(`meetings.answer.${other}`)}</button>
      </div>
    </section>
  );
}
