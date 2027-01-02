// The tutor's panel: the student asks their doubts and the tutor answers. It opens closed, says nothing by itself, and a
// turn goes on in the core whether it is open or not.
import retryIcon from "@fluentui/svg-icons/icons/arrow_clockwise_16_regular.svg?raw";
import dismissIcon from "@fluentui/svg-icons/icons/dismiss_20_regular.svg?raw";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { ImageInput } from "studyaid-client/api";
import { AttachmentTile } from "../../../common/AttachmentTile";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { useKept } from "../../../common/kept";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { ChatLog, ChatNote, LiveReply } from "../../chat/Chat";
import { Composer } from "../../chat/Composer";
import { useMedia } from "../../../common/useMedia";
import { useConnected } from "../../data/connection";
import { ActionError } from "../../common/ActionError";
import { QuoteChips } from "../../chat/Quotes";
import { stillSending } from "../../chat/useTurn";
import { captureOf } from "../../common/CapturePicker";
import { composeMessage } from "../../lib/tutorQuotes";
import { useChatDictation } from "../../voice/Dictated";
import { useExercise, useTutor } from "../contracts";
import { Conversation, isSaid, Message } from "./Conversation";
import "./tutor.css";
import { useTutorChat } from "./useTutorChat";

export default function Panel() {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { detail, closed } = useExercise();
  const { message, setMessage, close, closing, box: takeBox } = useTutor();
  const { transcript, turn, elsewhere, preparing, busy, error, unanswered, send, retry } = useTutorChat();
  // Apart from the message, which is kept at every letter.
  const [image, setImage] = useKept<ImageInput | null>(`studyaid.tutor.${detail.exercise.id}.image`);
  const [unreadable, setUnreadable] = useState<string | null>(null);

  const box = useRef<HTMLTextAreaElement>(null);
  const boxRef = useCallback(
    (element: HTMLTextAreaElement | null) => {
      box.current = element;
      takeBox(element);
    },
    [takeBox],
  );
  const toBox = () => box.current?.focus();
  // The button that opened it is gone. Under a finger the box would bring the keyboard, and they may only come to read.
  const touch = useMedia("(pointer: coarse)");
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) (touch ? panel : box).current?.focus();
  }, [touch]);

  const { text, quotes } = message;
  // Closed, the student still asks about the corrections and the solution, once the close is written.
  const connected = useConnected();
  const active = connected && !closing && (closed || detail.chatOpen);
  const write = (text: string) => setMessage((message) => ({ ...message, text }));
  const dictation = useChatDictation(`tutor/${detail.exercise.id}`, text, write, { target: detail.targetLanguage, disabled: !active });
  const entries = transcript.data ?? [];
  // What came after the tutor's last answer: the same words may have been sent before it.
  const asked = entries.slice(entries.findLastIndex(({ role, kind }) => role === "tutor" && kind === "message") + 1);
  const notes = [
    elsewhere && "stillAnswering",
    detail.submission?.state === "grading" && "submission",
    closing && "close",
  ].filter((note) => note !== false);

  const onSend = async () => {
    toBox();
    // Until the server has it, it stays written.
    if (!(await send(composeMessage(quotes, text), image))) return;
    setMessage((now) => ({ text: now.text === text ? "" : now.text, quotes: now.quotes.filter((quote) => !quotes.includes(quote)) }));
    if (image) setImage(null);
  };
  const onPaste = async (event: ClipboardEvent) => {
    const file = [...event.clipboardData.files].find(({ type }) => type.startsWith("image/"));
    // A table copied from a sheet comes with its picture too: its text is what was meant.
    if (!file || !active || event.clipboardData.types.includes("text/plain")) return;
    event.preventDefault();
    setUnreadable(null);
    try {
      setImage(await captureOf(file));
    } catch (error) {
      setUnreadable((error as Error).message);
    }
  };

  return (
    <section ref={panel} tabIndex={-1} aria-label={t("tutorPanel.ariaLabel")} className="tutor" onPaste={(event) => void onPaste(event)}>
      <header className="tutor-header">
        <h2>{t("uiLabels.tutor", { ns: "catalog" })}</h2>
        <Button
          className="button button-small button-ghost button-icon"
          aria-label={t("tutorPanel.close")}
          title={t("tutorPanel.close")}
          onClick={close}
        >
          <Icon svg={dismissIcon} />
        </Button>
      </header>

      <ChatLog label={t("uiLabels.tutor", { ns: "catalog" })} follow={[entries.length, turn?.startedAt, ...notes].join(" ")}>
        {transcript.isPending && <Skeleton shape="lines" />}
        {transcript.error && !transcript.data && <LoadError message={transcript.error.message} onRetry={transcript.refetch} />}
        {transcript.data && !turn && !entries.some(isSaid) && <p className="tutor-empty">{t("chat.empty")}</p>}
        {transcript.data && <Conversation entries={transcript.data} />}
        {turn?.sent && stillSending(turn, asked) && <Message {...turn.sent} live />}
        {turn && <LiveReply turn={turn} />}
        {notes.map((note) => (
          <ChatNote key={note}>{t(`tutorPanel.pending.${note}`)}</ChatNote>
        ))}
      </ChatLog>

      <Composer
        value={text}
        onChange={write}
        dictation={dictation}
        onSend={() => void onSend()}
        canSend={active && !busy && (text.trim() !== "" || quotes.length > 0 || !!image)}
        sending={preparing}
        disabled={!active}
        placeholder={touch && active && !closed ? t("studyaid.view.askDoubt", { ns: "translation" }) : t(closed ? "tutorPanel.placeholderAfterClose" : active || closing ? "tutorPanel.placeholder" : "tutorPanel.placeholderInactive")}
        box={boxRef}
        top={
          <>
            {error && <ActionError>{error.message}</ActionError>}
            {unreadable && <ActionError>{unreadable}</ActionError>}
            {active && !busy && unanswered && (
              <div className="tutor-unanswered rise">
                {!error && <span>{t("tutorPanel.unanswered")}</span>}
                <Button
                  className="button button-small"
                  onClick={() => {
                    // The button goes with what it asks again.
                    toBox();
                    void retry();
                  }}
                >
                  <Icon svg={retryIcon} small />
                  {t("tutorPanel.sendAgain")}
                </Button>
              </div>
            )}
            <QuoteChips
              quotes={quotes}
              onRemove={(index) => {
                setMessage((message) => ({ ...message, quotes: message.quotes.filter((_, i) => i !== index) }));
                toBox();
              }}
            />
            {image && (
              <div className="attachments">
                <AttachmentTile
                  attachment={{ mediaType: image.mediaType as "image/png", data: image.base64 }}
                  onRemove={() => {
                    setImage(null);
                    toBox();
                  }}
                />
              </div>
            )}
          </>
        }
      />
    </section>
  );
}
