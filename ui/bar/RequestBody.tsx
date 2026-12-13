import { useTranslation } from "react-i18next";
import { CardView } from "../cards/CardView";
import { Choices } from "../cards/Choices";
import { AnswerView, Streaming } from "./AnswerView";
import { Refused, SendFailed } from "./BarNotices";
import { Saved, Thinking, Unavailable } from "./BarStates";
import type { Request } from "./useRequest";
import "./request.css";

/** A request's progress and result (RF-02..RF-05, RF-38, RF-39): the same in the floating bar and in Home. `onOpen`
 * opens an answer's source in its app. */
export function RequestBody({ request: r, onOpen }: { request: Request; onOpen: (module: string) => void }) {
  const { t } = useTranslation();
  const moduleName = (module: string) => t(`${module}.name`, { defaultValue: module });
  const { card, reply, thinking } = r;
  return (
    <>
      {r.saved && <Saved module={r.saved} />}
      {r.saved && r.warnings.length > 0 && (
        <p className="bar-line bar-warning" role="alert">
          {t("bar.warnings", { module: moduleName(r.saved), warnings: r.warnings.join(" ") })}
        </p>
      )}
      {r.info && (
        <p className="bar-line" role="status">
          {r.info}
        </p>
      )}
      {thinking && (r.streamed === null ? <Thinking slow={r.slow} step={r.step} /> : <Streaming text={r.streamed} />)}
      {!thinking && card && (
        <CardView
          key={r.replyCount}
          card={card}
          onEdit={r.edit}
          onSave={() => r.save(card)}
          onRecovered={r.recover}
          onCancel={r.back}
          locked={r.unanswered}
          saving={r.sending}
        />
      )}
      {r.sending && card && (
        <p className="bar-line" role="status">
          {t("bar.sending", { module: moduleName(card.command.module) })}
        </p>
      )}
      {!thinking && card && r.sendError && (
        <SendFailed error={r.sendError} module={card.command.module} onRetry={() => r.retry(() => r.save(card))} onCancel={r.back} />
      )}
      {!thinking && reply?.kind === "choices" && <Choices modules={reply.modules} onPick={r.pick} />}
      {/* RNF-16: a region that is always there, so a screen reader reads the answer as it arrives. */}
      <div className="bar-live" aria-live="polite">
        {!thinking && reply?.kind === "answer" && <AnswerView text={reply.text} sources={reply.sources} onOpen={onOpen} />}
      </div>
      {(r.notice === "offline" || r.notice === "unavailable") && (
        <Unavailable code={r.notice} onRetry={() => r.retry(r.submit)} />
      )}
      {r.notice && r.notice !== "offline" && r.notice !== "unavailable" && (
        <Refused code={r.notice} onSaveAsSecret={r.saveAsSecret} />
      )}
    </>
  );
}
