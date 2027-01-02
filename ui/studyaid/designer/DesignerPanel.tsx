// The conversation with the course designer. What it proposes (a change of the syllabus, the student's profile)
// waits for the student's Apply, unless they let course changes in as they come. It is also a new student's first screen.
import newIcon from "@fluentui/svg-icons/icons/chat_add_20_regular.svg?raw";
import attachIcon from "@fluentui/svg-icons/icons/attach_16_regular.svg?raw";
import dismissIcon from "@fluentui/svg-icons/icons/dismiss_20_regular.svg?raw";
import infoIcon from "@fluentui/svg-icons/icons/info_16_regular.svg?raw";
import retryIcon from "@fluentui/svg-icons/icons/arrow_clockwise_16_regular.svg?raw";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AttachmentTile } from "../../common/AttachmentTile";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { useKept } from "../../common/kept";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { Switch } from "../../common/Switch";
import { useConfirm } from "../../common/useConfirm";
import { ChatLog, LiveReply } from "../chat/Chat";
import { Composer } from "../chat/Composer";
import { ActionError } from "../common/ActionError";
import { Asks } from "../common/Asks";
import { stillSending } from "../chat/useTurn";
import { useCurriculum } from "../curriculum/useCurriculum";
import { api } from "../data/client";
import { useConnected } from "../data/connection";
import { designerExamples } from "../lib/proposal";
import { useLatest } from "../lib/useLatest";
import { useChatDictation } from "../voice/Dictated";
import { Conversation, Message } from "./Conversation";
import "./designer.css";
import { Warning } from "./ProposalCard";
import { Proposals } from "./Proposals";
import { useDesigner } from "./useDesigner";
import { usePdf } from "./usePdf";

export function DesignerPanel(props: {
  /** What a button elsewhere asks for (build a course): it is written in the box, a new object each time, and the student
   * sends it. Without a text, only the box takes the focus. */
  request?: { text?: string } | null;
  /** The first conversation of a new student, which the designer opens: their profile, then their first course. */
  welcome?: boolean;
  /** Where it is a panel beside something: its ✕. */
  onClose?: () => void;
}) {
  const { request, welcome = false, onClose } = props;
  const { t } = useTranslation(["settings", "common"]);
  const { data: curriculum } = useCurriculum();
  const { state, turn, busy, error, start, stop, refresh } = useDesigner();
  const { data } = state;
  const entries = data?.transcript ?? [];
  const last = entries.at(-1);
  const [kept, setDraft] = useKept<string>("studyaid.designer.draft");
  const draft = kept ?? "";
  const latestDraft = useLatest(draft);
  const box = useRef<HTMLTextAreaElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const { pdf, attach, clear, problem, dragging, drop } = usePdf(busy);
  const confirm = useConfirm();

  const write = (text?: string) => {
    if (text !== undefined) setDraft(text);
    box.current?.focus();
  };
  const filled = useRef<typeof request>(null);
  useEffect(() => {
    if (!request || request === filled.current) return;
    filled.current = request;
    write(request.text);
  });

  const dictation = useChatDictation("designer", draft, setDraft);
  const send = async (message: string) => {
    const text = message.trim();
    if (!text || busy) return;
    const taken = await start("designer-turn", { text, documents: pdf ? [pdf] : undefined });
    // The box keeps the message until the server has it; one it never held (the welcome's) goes to it when refused.
    if (!taken) return latestDraft.current || setDraft(text);
    if (latestDraft.current === message) setDraft("");
    clear();
  };

  // A new student's conversation opens by itself, once.
  const connected = useConnected();
  const welcomed = useRef(false);
  useEffect(() => {
    if (!welcome || !connected || welcomed.current || !data || busy || entries.length > 0) return;
    welcomed.current = true;
    void send(t("curriculumAgent.welcomeStart"));
  });

  const autoApply = useMutation({ mutationFn: api.setAutoApply, onSuccess: refresh });
  const reset = useMutation({
    mutationFn: api.resetCurriculumAgent,
    onSuccess: () => {
      welcomed.current = false;
      return refresh();
    },
  });

  /** What it says it is at when it has not said it: after an app's line, it goes on with the plan. */
  const continuing = last?.role === "app" ? t("curriculumAgent.waiting.continuing") : undefined;
  const proposed = [data?.proposal?.id, data?.profileProposal?.id];
  return (
    <div className="designer" {...drop}>
      {confirm.dialog}
      <header className="designer-header">
        <h2>{t("curriculumAgent.title")}</h2>
        <Button
          className="button button-small button-ghost"
          aria-label={t("curriculumAgent.reset.confirm")}
          title={t("curriculumAgent.reset.confirm")}
          disabled={!connected || busy || reset.isPending || entries.length === 0}
          onClick={() =>
            confirm.ask({
              title: t("curriculumAgent.reset.title"),
              description: t("curriculumAgent.reset.description"),
              confirm: t("curriculumAgent.reset.confirm"),
              onConfirm: () => reset.mutate(),
            })
          }
        >
          <Icon svg={newIcon} />
          <span className="designer-reset">{t("curriculumAgent.reset.confirm")}</span>
        </Button>
        {onClose && (
          <Button
            className="button button-small button-ghost button-icon"
            aria-label={t("curriculumAgent.close")}
            title={t("curriculumAgent.close")}
            onClick={onClose}
          >
            <Icon svg={dismissIcon} />
          </Button>
        )}
      </header>

      <Asks>
        <ChatLog label={t("curriculumAgent.title")} follow={[entries.length, turn?.startedAt, ...proposed].join(" ")}>
          {state.isPending && <Skeleton shape="lines" />}
          {state.error && !data && <LoadError message={state.error.message} onRetry={state.refetch} />}
          {data && entries.length === 0 && !turn && !welcome && (
            <div className="designer-empty">
              <p>{t("curriculumAgent.empty")}</p>
              {designerExamples(t, curriculum?.tracks ?? []).map((example) => (
                <Button key={example} className="button button-small" onClick={() => write(example)}>
                  {example}
                </Button>
              ))}
            </div>
          )}
          <Conversation entries={entries} />
          {turn && stillSending(turn, entries) && <Message {...turn.sent!} live />}
          {turn ? (
            <LiveReply turn={turn} waiting={turn.sent ? undefined : continuing} />
          ) : (
            data?.busy && (
              <LiveReply
                turn={{ text: "", steps: [], startedAt: Date.parse(last?.ts ?? "") || state.dataUpdatedAt }}
                waiting={continuing ?? t("curriculumAgent.waiting.lastMessage")}
              />
            )
          )}
          {!busy && data?.interrupted && (
            <div className="designer-interrupted rise">
              <Warning>{t("curriculumAgent.interrupted")}</Warning>
              <Button
                className="button button-small"
                onClick={() => {
                  // The button goes with what it asks again.
                  box.current?.focus();
                  void start("designer-retry", {});
                }}
              >
                <Icon svg={retryIcon} small />
                {t("retry", { ns: "common" })}
              </Button>
            </div>
          )}
          {data && <Proposals state={data} busy={busy} refresh={refresh} onAnswered={() => box.current?.focus()} />}
        </ChatLog>

        <Composer
          value={draft}
          onChange={setDraft}
          dictation={dictation}
          onSend={() => void send(draft)}
          canSend={!busy && draft.trim() !== ""}
          onStop={turn ? stop : undefined}
          placeholder={t(welcome ? "curriculumAgent.placeholder.welcome" : "curriculumAgent.placeholder.change")}
          box={box}
          top={
            <>
              <Switch
                label={t("curriculumAgent.autoApply.label")}
                checked={!!data?.autoApply}
                disabled={!data || autoApply.isPending}
                onChange={(on) => autoApply.mutate(on)}
              >
                <span role="img" aria-label={t("curriculumAgent.autoApply.hint")} title={t("curriculumAgent.autoApply.hint")}>
                  <Icon svg={infoIcon} small />
                </span>
              </Switch>
              {error && <ActionError>{error.message}</ActionError>}
              {problem && <ActionError>{t(`curriculumAgent.attach.${problem}`)}</ActionError>}
              {pdf && (
                <div className="attachments">
                  <AttachmentTile
                    attachment={{ mediaType: pdf.mediaType, data: pdf.base64, name: pdf.name }}
                    onRemove={() => {
                      clear();
                      box.current?.focus();
                    }}
                  />
                </div>
              )}
            </>
          }
          actions={
            <>
              <input
                ref={files}
                type="file"
                accept="application/pdf"
                hidden
                onChange={(event) => {
                  void attach(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              <Button className="button button-small" disabled={busy} onClick={() => files.current?.click()}>
                <Icon svg={attachIcon} small />
                {t("curriculumAgent.attach.button")}
              </Button>
            </>
          }
        />
      </Asks>
      {dragging && <p className="designer-drop pop">{t("curriculumAgent.attach.drop")}</p>}
    </div>
  );
}
