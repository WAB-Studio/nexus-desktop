import stopIcon from "@fluentui/svg-icons/icons/stop_16_filled.svg?raw";
import type { KeyboardEvent, ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { ActionError } from "../common/ActionError";
import { TextBox } from "../../common/TextBox";
import { useMedia } from "../../common/useMedia";
import "./chat.css";

/** Voice input for the box: what is said goes after what was in it when the microphone was opened. */
export interface Dictation {
  /** The microphone, and its language where there is a choice. */
  button: ReactNode;
  listening: boolean;
  /** Words are still to come: they are waited for before the message goes. */
  busy: boolean;
  /** Why it could not; with `retry`, what was said is still there. */
  problem: { text: string; retry?: () => void } | null;
  /** Ends it, and what was said goes to the box. */
  stop: () => void;
}

/** What the placeholders end with, in brackets: the keys that send, which a phone's keyboard has not. */
const KEYS = / *\([^()]*\)$/;

/**
 * The message box of a chat with an agent: Enter sends, Shift+Enter adds a line (a phone's keyboard has no Shift+Enter: there it adds one). The text is the caller's, who empties it
 * once the message was taken: one that is refused is still there.
 */
export function Composer(props: {
  value: string;
  onChange: (text: string) => void;
  /** Enter or Send, when `canSend`. */
  onSend: () => void;
  canSend: boolean;
  /** It is on its way to the server. */
  sending?: boolean;
  /** While a turn runs that can be stopped: Send becomes Stop. */
  onStop?: () => void;
  /** Nothing can be written now. */
  disabled?: boolean;
  placeholder: string;
  box?: Ref<HTMLTextAreaElement>;
  /** Above the box: what goes with the message, and what went wrong. */
  top?: ReactNode;
  /** Beside Send. */
  actions?: ReactNode;
  dictation?: Dictation;
}) {
  const { value, onChange, sending, onStop, disabled, dictation } = props;
  const canSend = props.canSend && !dictation?.busy;
  const touch = useMedia("(pointer: coarse)");
  const { t } = useTranslation("settings");
  const send = () => {
    if (canSend) props.onSend();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // While composing (Chinese, Japanese), Enter is the word's.
    if (touch || event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  };
  return (
    <form
      className="study-composer"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      {props.top}
      <TextBox
        ref={props.box}
        rows={2}
        grow
        value={value}
        disabled={disabled}
        placeholder={dictation?.listening ? t("dictation.listening") : touch ? props.placeholder.replace(KEYS, "") : props.placeholder}
        onChange={(event) => {
          // Typing takes over from the microphone.
          if (dictation?.listening) dictation.stop();
          onChange(event.target.value);
        }}
        onKeyDown={onKeyDown}
      />
      {dictation?.problem && <ActionError onRetry={dictation.problem.retry}>{dictation.problem.text}</ActionError>}
      <div className="study-composer-row">
        {onStop ? (
          // Where Send was: the second press of a double click is not a Stop.
          <Button className="button button-small" onClick={(event) => event.detail < 2 && onStop()}>
            <Icon svg={stopIcon} small className="study-stop" />
            {t("chat.stop")}
          </Button>
        ) : (
          <Button type="submit" className="button button-small button-primary" pending={sending} disabled={!canSend}>
            {t("chat.send")}
          </Button>
        )}
        {props.actions}
        {dictation && <span className="study-composer-voice">{dictation.button}</span>}
      </div>
    </form>
  );
}
