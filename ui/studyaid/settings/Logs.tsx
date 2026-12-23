import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { LogLevel } from "studyaid-client/api";
import { ActionButton, Button } from "../../common/Button";
import { Disclosure } from "../../common/Disclosure";
import { LoadError } from "../../common/LoadError";
import { RadioGroup } from "../../common/RadioGroup";
import "../../settings/log.css";
import { api, keys } from "../data/client";

/** Each shows its own and the more severe ones. */
const LEVELS: LogLevel[] = ["error", "warn", "info"];
/** Of the server's pages. */
const PAGE = 200;
const EVERY_MS = 15_000;

/** What the server did and what failed, the newest first. */
export function Logs() {
  const { t, i18n } = useTranslation("settings");
  const [level, setLevel] = useState<LogLevel>("warn");
  const { data, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: keys.logs(level),
    queryFn: ({ pageParam }) => api.logs(level, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => (last.length < PAGE ? undefined : last.at(-1)!.id),
    refetchInterval: EVERY_MS,
  });
  const rows = data?.pages.flat() ?? [];
  const when = new Intl.DateTimeFormat(i18n.language, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return (
    <div className="study-logs">
      <p className="view-message">{t("logs.intro")}</p>
      <div className="study-setting-row">
        <RadioGroup
          inline
          label={t("logs.column.level")}
          value={level}
          choices={LEVELS.map((value) => ({ value, label: t(`logs.filter.${value}`) }))}
          onChange={setLevel}
        />
        <ActionButton className="button button-small" action={refetch}>
          {t("logs.refresh")}
        </ActionButton>
      </div>
      {error && <LoadError message={error.message} onRetry={refetch} />}
      {data && rows.length === 0 && <p className="view-message">{t("logs.empty")}</p>}
      {rows.length > 0 && (
        <div className="log-scroll" tabIndex={0} role="region" aria-label={t("page.logsTab")}>
          <table className="log-table">
            <thead>
              <tr>
                {(["when", "level", "source", "message"] as const).map((column) => (
                  <th key={column} scope="col">
                    {t(`logs.column.${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ id, ts, level, source, message, detail }) => (
                <tr key={id} className={`log-${level}`}>
                  <td className="log-nowrap">{when.format(new Date(ts))}</td>
                  <td className="log-nowrap">{t(`logs.level.${level}`)}</td>
                  <td className="log-nowrap">{source}</td>
                  <td>
                    {message}
                    {detail && (
                      <Disclosure lazy summary={t("logs.details")}>
                        <pre className="study-log-detail">{detail}</pre>
                      </Disclosure>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {hasNextPage && (
        <Button className="button button-small" pending={isFetchingNextPage} onClick={() => void fetchNextPage()}>
          {t("logs.older")}
        </Button>
      )}
    </div>
  );
}
