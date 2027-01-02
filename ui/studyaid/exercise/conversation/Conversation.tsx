// The exercise's conversation with the person another agent plays: beside the work, in its card, or as the whole work, in its
// tab. It is spoken: each turn is a take, sent as it was understood; the other's lines are said in the app's voice.
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ConversationPhrase } from "studyaid-client/conversation";
import { Button } from "../../../common/Button";
import { useKept } from "../../../common/kept";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { Bubble, ChatLog, ChatNote } from "../../chat/Chat";
import { ActionError } from "../../common/ActionError";
import { Listen } from "../../common/Listen";
import { useAwake } from "../../lib/useAwake";
import { sayWord } from "../../voice/sound";
import { isEnough, spokenOf, Take, type Said } from "../../voice/Take";
import { VoiceNote } from "../../voice/VoiceNote";
import { useExercise } from "../contracts";
import "./conversation.css";
import { lineOf, PartnerLine } from "./PartnerLine";
import { useConversation } from "./useConversation";

/** `shown`: it is on screen. `before`: over what is said. `unable`: what to do where nothing can be recorded. `children`:
 * under the turn being said, once one was sent. */
export default function Conversation(props: { shown?: boolean; before?: ReactNode; unable?: ReactNode; children?: ReactNode }) {
  const { shown = true, before, unable, children } = props;
  const { t } = useTranslation("exercise");
  const { closed, frozen, detail } = useExercise();
  const { state, language, turns, phrases, sent, reply, busy, error, unanswered, voice, send, again } = useConversation();
  useAwake(shown && !frozen, `${turns.length} ${busy}`);
  if (state.error && !state.data) return <LoadError message={state.error.message} onRetry={state.refetch} />;
  if (!state.data) return <Skeleton shape="lines" />;
  const open = !closed && detail.submission?.state !== "grading";
  const left = open && unanswered;
  const last = turns.at(-1);
  const over = last?.role === "partner" ? lineOf(last.text).over : undefined;
  const spoke = sent !== null || turns.some(({ role }) => role !== "partner");
  return (
    <div className="talk">
      <ChatLog label={t("speak.turns")} follow={`${turns.length} ${sent} ${busy}`}>
        {before}
        {turns.length === 0 && sent === null && <ChatNote>{t("speak.empty")}</ChatNote>}
        {turns.map((turn) =>
          turn.role === "partner" ? (
            <PartnerLine key={turn.ts} turn={turn} language={language} voice={voice} />
          ) : (
            <Mine key={turn.ts} text={turn.text} language={language} />
          ),
        )}
        {sent !== null && <Mine text={sent} language={language} live />}
        {reply && (
          <Bubble from="agent" label={t("speak.them")} live>
            <p lang={language}>{reply}</p>
          </Bubble>
        )}
      </ChatLog>
      {(left || error) && (
        <ActionError onRetry={left && !frozen ? () => void again() : undefined}>{error?.message ?? t("speak.unanswered")}</ActionError>
      )}
      <VoiceNote language={language} />
      {open && (
        <Turn exercise={detail.exercise.id} language={language} phrases={phrases} busy={busy} off={frozen} over={over} unable={unable} onSend={send}>
          {spoke && !over && children}
        </Turn>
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

/** Words the student was taught, each to be heard. */
function Help({ phrases, language }: { phrases: ConversationPhrase[]; language: string }) {
  const { t } = useTranslation("exercise");
  return (
    <div className="talk-help rise">
      <p className="talk-quiet">{t("speak.helpHint")}</p>
      <ul>
        {phrases.map(({ text, means }) => (
          <li key={text}>
            <Listen className="button button-small button-icon button-ghost" label={t("figure.play", { word: text })} play={() => sayWord(text, language)} />
            <span lang={language}>{text}</span>
            <span className="talk-quiet">{means}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Whose turn it is and, for the thumb, how to take it: it is said, read as it was understood, and sent. */
function Turn(props: {
  exercise: string;
  language: string;
  phrases: ConversationPhrase[];
  busy: boolean;
  /** Nothing can be asked now. */
  off: boolean;
  /** What the other person left to read as they said goodbye. */
  over?: string;
  unable?: ReactNode;
  /** Whether the server took it. */
  onSend: (text: string, spoken: ReturnType<typeof spokenOf>) => Promise<boolean>;
  children?: ReactNode;
}) {
  const { language, phrases, busy, off, over, onSend, children } = props;
  const { t } = useTranslation("exercise");
  // Until it is sent, also with the window closed.
  const [said, setSaid] = useKept<Said | null>(`studyaid.talk.${props.exercise}`);
  const [sending, setSending] = useState(false);
  const [helping, setHelping] = useState(false);
  const send = async (said: Said) => {
    setSending(true);
    if (await onSend(said.text, spokenOf(said))) setSaid(null);
    setSending(false);
  };
  return (
    <div className="talk-turn">
      <div className="talk-head">
        <p role="status">{busy ? t("speak.answering") : (over ?? (!said && !off && t("speak.yourTurn")))}</p>
        {phrases.length > 0 && (
          <Button className="button button-small button-ghost" aria-expanded={helping} onClick={() => setHelping(!helping)}>
            {t("speak.help")}
          </Button>
        )}
      </div>
      {helping && <Help phrases={phrases} language={language} />}
      <Take place={`talk/${props.exercise}`} language={language} said={said} onSaid={setSaid} disabled={sending || busy || off} unable={props.unable}>
        {said && isEnough(said) && (
          <Button className="button button-primary talk-send" pending={sending} disabled={busy || off} onClick={() => void send(said)}>
            {t("speak.send")}
          </Button>
        )}
      </Take>
      {children}
    </div>
  );
}
