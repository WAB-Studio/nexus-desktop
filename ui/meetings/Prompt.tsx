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
import "./Prompt.css";
import { ServerPrompt } from "./ServerPrompt";
import { Status } from "./Status";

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
  const { t, i18n } = useTranslation();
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
    const observer = new ResizeObserver(() =>
      fitMeetingPrompt(element.offsetHeight).catch(() => {}),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <main className="meeting-prompts">
      <div ref={list} className="meeting-prompts-list">
        {prompts.map((prompt) => {
          if (prompt.kind === "server")
            return <ServerPrompt key={prompt.id} prompt={prompt} />;
          const [main, other] = answers[prompt.kind];
          return (
            <section key={prompt.id} className="meeting-prompt">
              <p className="meeting-prompt-question">
                {t(`meetings.question.${prompt.kind}`)}
              </p>
              <p className="meeting-prompt-detail">
                {t(`meetings.apps.${prompt.app}`)}
                {prompt.kind === "recover" &&
                  ` · ${new Date(prompt.started_at_ms).toLocaleString(i18n.language)}`}
                {prompt.title && ` · ${prompt.title}`}
              </p>
              <div className="meeting-prompt-actions">
                <button
                  className="primary"
                  onClick={() => answerMeetingPrompt(prompt.id, main)}
                >
                  {t(`meetings.answer.${main}`)}
                </button>
                <button onClick={() => answerMeetingPrompt(prompt.id, other)}>
                  {t(`meetings.answer.${other}`)}
                </button>
              </div>
            </section>
          );
        })}
        <Status />
        <Captions />
      </div>
    </main>
  );
}
