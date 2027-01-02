import closeIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { closeNotice, notice, runNoticeAction } from "../api/notice";
import { Icon } from "../common/Icon";
import { Updating } from "./Updating";
import "./notice.css";

const Peek = lazy(() => import("./Peek"));

/** RF-69: a notification shown on another screen while the main one has a fullscreen game or a recording. The core
 * closes it after a few seconds; × closes it now, and a click does its only action. */
export function Notice() {
  const { t } = useTranslation();
  if (!notice) return null;
  if ("progress" in notice) return <Updating title={notice.title} />;
  const { title, body, action, peek } = notice;
  if (peek)
    return (
      <Suspense>
        <Peek line={title} action={action} off={peek} />
      </Suspense>
    );
  const close = () => closeNotice().catch(() => {});
  const open = action ? () => runNoticeAction(action).finally(close) : undefined;
  return (
    <main className="notice">
      <section className={action ? "notice-card actionable" : "notice-card"} aria-label={title} onClick={open}>
        <header className="notice-head">
          <span className="notice-title">{title}</span>
          <button
            className="notice-close"
            aria-label={t("notice.close")}
            title={t("notice.close")}
            onClick={(event) => {
              event.stopPropagation();
              close();
            }}
          >
            <Icon svg={closeIcon} />
          </button>
        </header>
        {body && <p className="notice-body">{body}</p>}
      </section>
    </main>
  );
}
