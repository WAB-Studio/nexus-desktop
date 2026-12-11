import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import {
  answerMeetingPrompt,
  fitMeetingPrompt,
  meetingMicrophones,
  meetingPrompts,
  meetingRecordingDefaults,
  onMeetingsChanged,
  type MeetingAnswer,
  type MeetingPrompt,
} from "../api/meetings";
import { meetingsSettings } from "../api/meetingsSettings";
import { Captions } from "./Captions";
import { isoStamp } from "./live";
import "./Prompt.css";
import { ServerPrompt } from "./ServerPrompt";
import { Status } from "./Status";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";

/** RF-27: how long "Record this meeting?" waits before the core answers "Not now"; its countdown bar shows it. */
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
  const { t } = useTranslation();
  const [prompts, setPrompts] = useState<MeetingPrompt[]>([]);
  const [failed, setFailed] = useState(false);
  const list = useRef<HTMLDivElement>(null);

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

/** One "Record this meeting?" or "Keep this recording?"; the first has a close button, "Not now". */
function AskPrompt({ prompt }: { prompt: Extract<MeetingPrompt, { kind: "record" | "recover" }> }) {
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

  const uses = useWhatItUses(asking);
  return (
    <section className="meeting-prompt">
      <p className="meeting-prompt-question">
        {t(`meetings.question.${prompt.kind}`)}
        {asking && (
          <button
            className="meeting-prompt-close"
            aria-label={t("meetings.answer.close")}
            title={t("meetings.answer.close")}
            onClick={() => answer("not_now")}
          >
            <span aria-hidden dangerouslySetInnerHTML={{ __html: dismissIcon }} />
          </button>
        )}
      </p>
      <p className="meeting-prompt-detail">
        {t(`meetings.apps.${prompt.app}`)}
        {prompt.kind === "recover" && ` · ${isoStamp(prompt.started_at_ms)}`}
      </p>
      {uses && <p className="meeting-prompt-detail">{uses}</p>}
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

/** R5-27: the microphone and language "Record" uses (the remembered ones), so it's known before the click. */
function useWhatItUses(asking: boolean): string | null {
  const { t } = useTranslation();
  const [uses, setUses] = useState<string | null>(null);
  useEffect(() => {
    if (!asking) return;
    Promise.all([meetingRecordingDefaults(), meetingMicrophones(), meetingsSettings()]).then(([defaults, mics, view]) => {
      const fallback = mics.find((mic) => mic.default);
      const mic =
        defaults.mic.kind === "none"
          ? t("meetings.recorder.noMic")
          : defaults.mic.kind === "device"
            ? defaults.mic.name
            : fallback
              ? t("meetings.recorder.defaultMic", { name: fallback.name })
              : t("meetings.recorder.defaultOnly");
      setUses(`${mic} · ${t(`meetings.recorder.languages.${view.settings.language ?? "multi"}`)}`);
    }, () => {});
  }, [asking, t]);
  return uses;
}
