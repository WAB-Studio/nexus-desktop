import { useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { testMcpStart, testMcpStop, type TestMcpStarted } from "../api/testMcp";
import { useTestMcp } from "./useTestMcp";
import "./testing.css";

/** RF-43: Settings' switch for the test MCP. The key it shows is gone once this view closes. */
export function TestMcpSwitch() {
  const { t } = useTranslation();
  const status = useTestMcp();
  const [started, setStarted] = useState<TestMcpStarted | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const on = status?.on ?? false;

  const turnOn = (discardPending = false) => {
    setError(null);
    setPending(false);
    testMcpStart(discardPending).then(setStarted, (e) => {
      const code = errorCode(e);
      setPending(code === "pending_work");
      setError(t(`testing.errors.${code}`, { defaultValue: t("testing.errors.failed") }));
    });
  };
  const turnOff = () => {
    setStarted(null);
    testMcpStop().catch(() => {});
  };

  return (
    <fieldset className="settings-group">
      <legend>{t("testing.title")}</legend>
      <p className="settings-hint">{t("testing.description")}</p>
      <div className="settings-row">
        <button type="button" className="settings-button" aria-pressed={on} onClick={on ? turnOff : () => turnOn()}>
          {on ? t("testing.turnOff") : t("testing.turnOn")}
        </button>
      </div>
      {error && (
        <p role="alert" className="settings-error">
          {error}
        </p>
      )}
      {pending && !on && (
        <div className="settings-row">
          <button type="button" className="settings-button" onClick={() => turnOn(true)}>
            {t("testing.discardAndTurnOn")}
          </button>
        </div>
      )}
      {on && started && (
        <dl className="test-mcp-access">
          <dt>{t("testing.address")}</dt>
          <dd>
            <code>{started.url}</code>
          </dd>
          <dt>{t("testing.key")}</dt>
          <dd>
            <code>{started.key}</code>{" "}
            <button
              type="button"
              className="settings-button"
              onClick={() => navigator.clipboard.writeText(started.key)}
            >
              {t("testing.copy")}
            </button>
          </dd>
        </dl>
      )}
    </fieldset>
  );
}
