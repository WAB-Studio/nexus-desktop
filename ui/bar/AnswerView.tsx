import { useTranslation } from "react-i18next";
import type { Source } from "../api/interpret";
import { Markdown } from "../markdown/Markdown";

/** RF-05: the answer growing while Claude writes it; screen readers hear it as it comes. */
export function Streaming({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <div className="bar-streaming" aria-live="polite">
      <Markdown text={text} className="bar-answer" />
      <span className="bar-state-end">{t("bar.escCancels")}</span>
    </div>
  );
}

/** RF-05: the final answer, and the items it was read from; one opens its app's view. */
export function AnswerView({ text, sources, onOpen }: { text: string; sources: Source[]; onOpen: (module: string) => void }) {
  const { t } = useTranslation();
  return (
    <>
      <Markdown text={text} className="bar-answer" />
      {sources.length > 0 && (
        <div className="bar-sources" role="group" aria-label={t("bar.sources")}>
          {sources.map(({ module, label }) => (
            <button key={`${module}:${label}`} type="button" className="bar-source" onClick={() => onOpen(module)}>
              {t("bar.source", { module: t(`${module}.name`, { defaultValue: module }), label })}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
