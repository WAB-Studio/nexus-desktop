// The exercise's conversation with the person another agent plays, in its card. It is spoken: each turn is recorded and
// written down here, and sent as it was heard; the other's lines are said in the app's voice.
import repeatIcon from "@fluentui/svg-icons/icons/arrow_counterclockwise_16_regular.svg?raw";
import micIcon from "@fluentui/svg-icons/icons/mic_16_regular.svg?raw";
import stopIcon from "@fluentui/svg-icons/icons/record_stop_16_regular.svg?raw";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { stopRecording } from "../../../api/studyaidVoice";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { useKept } from "../../../common/kept";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { Bubble, ChatLog, ChatNote } from "../../chat/Chat";
import { ActionError } from "../../common/ActionError";
import { joinSpoken } from "../../voice/Dictated";
import { VoiceSettings } from "../../voice/MicButton";
import { PlayMine } from "../../voice/SpokenBox";
import { MOST_RECORDINGS, useMicrophone } from "../../voice/useMicrophone";
import { VoiceNote } from "../../voice/VoiceNote";
import { useWhisper } from "../../voice/whisper";
import { useExercise } from "../contracts";
import "./conversation.css";
import { PartnerLine } from "./PartnerLine";
import { useConversation } from "./useConversation";

/** The turn being said, until it is sent or said again. */
interface Draft {
  recordings: string[];
  seconds: number;
  heard: string;
  /** Of the last recording, to be heard. */
  path: string;
}
const NOTHING: Draft = { recordings: [], seconds: 0, heard: "", path: "" };

export default function Conversation() {
  const { t } = useTranslation("exercise");
  const { closed, detail } = useExercise();
  const { state, language, turns, sent, reply, busy, error, send } = useConversation();
  if (state.error && !state.data) return <LoadError message={state.error.message} onRetry={state.refetch} />;
  if (!state.data) return <Skeleton shape="lines" />;
  return (
    <div className="talk">
      <ChatLog label={t("speak.turns")} follow={`${turns.length} ${sent} ${busy}`}>
        {turns.length === 0 && !sent && <ChatNote>{t("speak.empty")}</ChatNote>}
        {turns.map(({ ts, role, text }) =>
          role === "partner" ? (
            <PartnerLine key={ts} text={text} language={language} />
          ) : (
            <Bubble key={ts} from="student" label={t("speak.you")}>
              <p lang={language}>{text}</p>
            </Bubble>
          ),
        )}
        {sent && (
          <Bubble from="student" label={t("speak.you")} live>
            <p lang={language}>{sent}</p>
          </Bubble>
        )}
        {reply && (
          <Bubble from="agent" label={t("speak.them")} live>
            <p lang={language}>{reply}</p>
          </Bubble>
        )}
        {busy && !reply && <ChatNote>{t("speak.answering")}</ChatNote>}
      </ChatLog>
      {error && <ActionError>{error.message}</ActionError>}
      <VoiceNote language={language} />
      {!closed && <Turn exercise={detail.exercise.id} language={language} busy={busy} onSend={send} />}
    </div>
  );
}

function Turn(props: {
  exercise: string;
  language: string;
  busy: boolean;
  /** Whether the server took it. */
  onSend: (heard: string, spoken: { recordings: string[]; seconds: number }) => Promise<boolean>;
}) {
  const { language, busy, onSend } = props;
  const { t } = useTranslation(["exercise", "settings"]);
  const whisper = useWhisper();
  const [kept, setDraft] = useKept<Draft>(`studyaid.conversation.${props.exercise}`);
  const draft = kept ?? NOTHING;
  const [sending, setSending] = useState(false);
  const mic = useMicrophone({
    end: () => stopRecording(language),
    onHeard: ({ recording, heard, path }, seconds) => {
      const said = heard?.text.trim();
      if (!said) return t("speak.notHeard");
      setDraft({ recordings: [...draft.recordings, recording], seconds: draft.seconds + seconds, heard: joinSpoken(draft.heard, said), path });
    },
  });
  if (whisper !== "here")
    return (
      whisper && (
        <div role="alert" className="talk-off">
          <p>{t(whisper === "coming" ? "dictation.downloading" : "speak.speechOff", { ns: whisper === "coming" ? "settings" : "exercise" })}</p>
          {whisper === "missing" && (
            <>
              <p>{t("speak.speechOffHow")}</p>
              <VoiceSettings />
            </>
          )}
        </div>
      )
    );

  const { state, problem } = mic;
  const listening = state === "listening";
  const send = async () => {
    setSending(true);
    const { recordings, seconds, heard } = draft;
    if (await onSend(heard, { recordings, seconds })) setDraft(NOTHING);
    setSending(false);
  };
  return (
    <div className="talk-turn">
      {draft.heard && (
        <div className="rise">
          <h3>{t("speak.heard")}</h3>
          <p lang={language} className="talk-heard">
            {draft.heard}
          </p>
        </div>
      )}
      <p role="status" className="talk-line">
        {state === "writing" ? t("speak.transcribing") : listening && t("dictation.listening", { ns: "settings" })}
      </p>
      {problem && <ActionError onRetry={problem.retry}>{problem.text}</ActionError>}
      <div className="talk-actions">
        {draft.heard && state === "idle" && (
          <>
            <PlayMine path={draft.path} />
            <Button className="button button-small button-ghost" disabled={sending} onClick={() => setDraft(NOTHING)}>
              <Icon svg={repeatIcon} small />
              {t("speak.again")}
            </Button>
          </>
        )}
        <Button
          ref={mic.meter}
          className="button button-small mic"
          aria-pressed={listening}
          pending={state === "opening" || state === "writing"}
          disabled={sending || draft.recordings.length === MOST_RECORDINGS}
          onClick={listening ? mic.stop : mic.start}
        >
          <Icon svg={listening ? stopIcon : micIcon} small />
          {t(listening ? "speak.stop" : "speak.record")}
        </Button>
        <Button className="button button-small button-primary" pending={sending} disabled={busy || state !== "idle" || !draft.heard} onClick={() => void send()}>
          {t("speak.send")}
        </Button>
      </div>
    </div>
  );
}
