import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Command } from "../api/interpret";
import { discardPending, queue, retryQueued } from "../api/outbox";
import { Discard } from "./Discard";
import { List } from "./List";

type Item = { kind: "text"; id: number; text: string } | { kind: "command"; command: Command };

/**
 * What waits: texts typed or dictated without Claude (RF-38) and confirmed commands their module didn't take yet
 * (RF-39). A text can be retried now or discarded; a command, discarded.
 */
export function Queue() {
  const { t } = useTranslation();
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () =>
    queue().then(
      ({ texts, commands }) =>
        setItems([
          ...texts.map(({ id, text }) => ({ kind: "text" as const, id, text })),
          ...commands.map((command) => ({ kind: "command" as const, command })),
        ]),
      () => setFailed(true),
    );
  useEffect(() => {
    load();
  }, []);

  const act = (action: Promise<void>) => action.then(load, () => setFailed(true));

  return (
    <List
      title={t("window.queue")}
      empty={t("window.queueEmpty")}
      items={items}
      failed={failed}
      keyOf={(item) => (item.kind === "text" ? `text-${item.id}` : item.command.id)}
      actions={
        items && items.length > 0 ? (
          <Discard label={t("window.discardAll")} ask={t("window.discardAllAsk")} onYes={() => act(discardPending({}))} />
        ) : null
      }
      render={(item) =>
        item.kind === "text" ? (
          <>
            <span className="row-title">{item.text}</span>
            <span className="row-actions">
              <button type="button" className="row-button" onClick={() => act(retryQueued(item.id))}>
                {t("window.retry")}
              </button>
              <Discard
                label={t("window.discard")}
                ask={t("window.discardAsk")}
                onYes={() => act(discardPending({ text: item.id }))}
              />
            </span>
          </>
        ) : (
          <>
            <span className="row-title">
              {t(`${item.command.module}.name`, { defaultValue: item.command.module })} ·{" "}
              {t(`${item.command.module}.actions.${item.command.action}`, { defaultValue: item.command.action })}
            </span>
            <span className="row-actions">
              <Discard
                label={t("window.discard")}
                ask={t("window.discardAsk")}
                onYes={() => act(discardPending({ command: item.command.id }))}
              />
            </span>
            <span className="row-detail">{t("window.waitingForModule")}</span>
          </>
        )
      }
    />
  );
}
