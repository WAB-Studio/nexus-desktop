import { useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { testMcpStart, testMcpStop, type TestMcpStarted } from "../api/testMcp";
import { useTestMcp } from "./useTestMcp";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";
import "./testing.css";

/** RF-43: Settings' switch for the test MCP. The key it shows is gone once this view closes. */
export function TestMcpSwitch() {
  const { t, i18n } = useTranslation();
  const status = useTestMcp();
  const [started, setStarted] = useState<TestMcpStarted | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const on = status?.on ?? false;

  // Turning it on or off waits for the background jobs to pause or go on: it can take a moment.
  const turning = useAction(() => {
    setError(null);
    if (on) {
      setStarted(null);
      return testMcpStop().catch(() => {});
    }
    return testMcpStart().then(setStarted, (e) =>
      setError(t(`testing.errors.${errorCode(e)}`, { defaultValue: t("testing.errors.failed") })),
    );
  });

  const until =
    on && status?.expiresAtMs
      ? new Intl.DateTimeFormat(i18n.language, { timeStyle: "short" }).format(status.expiresAtMs)
      : null;
  const url = started?.url ?? status?.url;

  // The board's status box: a dot and the state, Turn on or off, then the address and the key shown only once.
  return (
    <fieldset className="settings-group">
      <legend>{t("testing.title")}</legend>
      <p className="settings-hint">{t("testing.description")}</p>
      <div className="test-mcp-box">
        <div className="test-mcp-state">
          <span className="test-mcp-dot" data-on={on || undefined} aria-hidden />
          <span className="test-mcp-label">{until ? t("testing.on", { time: until }) : t("testing.off")}</span>
          <Button
            className="button button-small"
            aria-pressed={on}
            pending={turning.pending}
            onClick={() => void turning.run()}
          >
            {on ? t("testing.turnOff") : t("testing.turnOn")}
          </Button>
        </div>
        {on && (
          <dl className="test-mcp-access">
            {url && (
              <>
                <dt>{t("testing.address")}</dt>
                <dd>
                  <code className="mono">{url}</code>
                </dd>
              </>
            )}
            {started && (
              <>
                <dt>{t("testing.key")}</dt>
                <dd className="test-mcp-key">
                  <code className="mono">{started.key}</code>
                  <button
                    type="button"
                    className="button button-small button-primary"
                    onClick={() => navigator.clipboard.writeText(started.key).then(() => setCopied(true), () => {})}
                  >
                    {t(copied ? "testing.copied" : "testing.copy")}
                  </button>
                </dd>
              </>
            )}
          </dl>
        )}
      </div>
      {error && (
        <p role="alert" className="settings-error">
          {error}
        </p>
      )}
    </fieldset>
  );
}
