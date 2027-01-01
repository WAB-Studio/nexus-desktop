// The exercise's conversation with the person another agent plays: beside the work, in its card, or as the whole work, in its
// tab. It is spoken: each turn is a take, sent as it was understood; the other's lines are said in the app's voice.
import speakerIcon from "@fluentui/svg-icons/icons/speaker_2_16_regular.svg?raw";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ConversationPhrase } from "studyaid-client/conversation";
import { Button } from "../../../common/Button";
import { Disclosure } from "../../../common/Disclosure";
import { Icon } from "../../../common/Icon";
import { useKept } from "../../../common/kept";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { Bubble, ChatLog, ChatNote } from "../../chat/Chat";
import { ActionError } from "../../common/ActionError";
import { sayWord } from "../../voice/sound";
import { isEnough, spokenOf, Take, type Said } from "../../voice/Take";
import { VoiceNote } from "../../voice/VoiceNote";
import { useExercise } from "../contracts";
import "./conversation.css";
import { PartnerLine } from "./PartnerLine";
import { useConversation } from "./useConversation";

/** `unable`: what to do where nothing can be recorded. `children`: under the turn being said, once one was sent. */
export default function Conversation({ unable, children }: { unable?: ReactNode; children?: ReactNode }) {
  const { t } = useTranslation("exercise");
  const { closed, detail } = useExercise();
  const { state, language, turns, phrases, sent, reply, busy, error, send } = useConversation();
  if (state.error && !state.data) return <LoadError message={state.error.message} onRetry={state.refetch} />;
  if (!state.data) return <Skeleton shape="lines" />;
  const spoke = sent !== null || turns.some(({ role }) => role !== "partner");
  return (
    <div className="talk">
      <ChatLog label={t("speak.turns")} follow={`${turns.length} ${sent} ${busy}`}>
        {turns.length === 0 && sent === null && <ChatNote>{t("speak.empty")}</ChatNote>}
        {turns.map(({ ts, role, text }) =>
          role === "partner" ? <PartnerLine key={ts} text={text} language={language} /> : <Mine key={ts} text={text} language={language} />,
        )}
        {sent !== null && <Mine text={sent} language={language} live />}
        {reply && (
          <Bubble from="agent" label={t("speak.them")} live>
            <p lang={language}>{reply}</p>
          </Bubble>
        )}
        {busy && !reply && <ChatNote>{t("speak.answering")}</ChatNote>}
      </ChatLog>
      {error && <ActionError>{error.message}</ActionError>}
      <VoiceNote language={language} />
      {!closed && detail.submission?.state !== "grading" && (
        <div className="talk-turn">
          {phrases.length > 0 && <Help phrases={phrases} language={language} />}
          <Turn exercise={detail.exercise.id} language={language} busy={busy} unable={unable} onSend={send} />
          {spoke && children}
        </div>
      )}
    </div>
  );
}

/** What the student said, as it was understood. */
function Mine({ text, language, live }: { text: string; language: string; live?: boolean }) {
  const { t } = useTranslation("exercise");
  return (
    <Bubble from="student" label={t("speak.you")} live={live}>
      {text ? <p lang={language}>{text}</p> : <p className="talk-quiet">{t("speak.nothingSaid")}</p>}
    </Bubble>
  );
}

/** Closed until it is needed: words the student was taught, each to be heard. */
function Help({ phrases, language }: { phrases: ConversationPhrase[]; language: string }) {
  const { t } = useTranslation("exercise");
  return (
    <Disclosure className="talk-help" summary={t("speak.help")}>
      <p className="talk-quiet">{t("speak.helpHint")}</p>
      <ul>
        {phrases.map(({ text, means }) => {
          const listen = t("figure.play", { word: text });
          return (
            <li key={text}>
              <Button className="button button-small button-icon button-ghost" aria-label={listen} title={listen} onClick={() => void sayWord(text, language)}>
                <Icon svg={speakerIcon} small />
              </Button>
              <span lang={language}>{text}</span>
              <span className="talk-quiet">{means}</span>
            </li>
          );
        })}
      </ul>
    </Disclosure>
  );
}

function Turn(props: {
  exercise: string;
  language: string;
  busy: boolean;
  unable?: ReactNode;
  /** Whether the server took it. */
  onSend: (text: string, spoken: ReturnType<typeof spokenOf>) => Promise<boolean>;
}) {
  const { busy, onSend } = props;
  const { t } = useTranslation("exercise");
  // Until it is sent, also with the window closed.
  const [said, setSaid] = useKept<Said | null>(`studyaid.talk.${props.exercise}`);
  const [sending, setSending] = useState(false);
  const send = async (said: Said) => {
    setSending(true);
    if (await onSend(said.text, spokenOf(said))) setSaid(null);
    setSending(false);
  };
  return (
    <Take language={props.language} said={said} onSaid={setSaid} disabled={sending || busy} unable={props.unable}>
      {said && isEnough(said) && (
        <Button className="button button-small button-primary talk-send" pending={sending} disabled={busy} onClick={() => void send(said)}>
          {t("speak.send")}
        </Button>
      )}
    </Take>
  );
}
