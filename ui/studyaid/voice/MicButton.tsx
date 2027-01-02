import micIcon from "@fluentui/svg-icons/icons/mic_20_regular.svg?raw";
import stopIcon from "@fluentui/svg-icons/icons/record_stop_20_regular.svg?raw";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { ActionError } from "../common/ActionError";
import { platform } from "../platform";
import type { Microphone } from "./useMicrophone";
import "./voice.css";
import { useWhisper } from "./whisper";

/** Opens the microphone, or ends what is being said; a halo shows how loud it is. Without a model to hear with, its name
 * says why; pressed, so does its line. */
export function MicButton({ mic, disabled }: { mic: Microphone; disabled?: boolean }) {
  const { t } = useTranslation("settings");
  const whisper = useWhisper();
  const { state } = mic;
  const listening = state === "listening";
  const without = whisper === "missing" ? "dictation.unsupported" : whisper === "coming" && "dictation.downloading";
  const name = t(listening ? "dictation.stop" : state === "writing" ? "spoken.transcribing" : without || "dictation.start");
  const busy = state === "opening" || state === "writing";
  return (
    <Button
      ref={mic.meter}
      className="button button-small button-icon button-ghost mic"
      aria-label={name}
      title={name}
      aria-pressed={listening}
      data-without={!!without || undefined}
      disabled={disabled}
      pending={busy}
      onClick={listening ? mic.stop : mic.start}
    >
      {!busy && <Icon svg={listening ? stopIcon : micIcon} />}
    </Button>
  );
}

/** Where the Whisper models are. */
export function VoiceSettings() {
  const { t } = useTranslation();
  const { openSettings } = platform;
  if (!openSettings) return null;
  return (
    <Button className="button button-small" onClick={() => openSettings("voice")}>
      {t("studyaid.view.settings")}
    </Button>
  );
}

/** What the microphone is at, and what went wrong with it. `children`: what to say while it is nothing. */
export function MicLine({ mic, children }: { mic: Microphone; children?: ReactNode }) {
  const { t } = useTranslation("settings");
  const whisper = useWhisper();
  const { state, problem } = mic;
  return (
    <>
      <p role="status" className="mic-line">
        {state === "listening" ? t("dictation.listening") : state === "writing" ? t("spoken.transcribing") : children}
      </p>
      {problem && (
        <ActionError onRetry={problem.retry}>
          {problem.text}
          {whisper === "missing" && <VoiceSettings />}
        </ActionError>
      )}
    </>
  );
}

/** A text box with the microphone in its corner; `line`, under it. */
export const WithMic = ({ mic, line, children }: { mic: Microphone; line?: ReactNode; children: ReactNode }) => (
  <div className="with-mic">
    <div className="with-mic-box">
      {children}
      <MicButton mic={mic} />
    </div>
    <MicLine mic={mic}>{line}</MicLine>
  </div>
);
