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
  const [copied, setCopied] = useState(false);
  const on = status?.on ?? false;

  const turnOn = () => {
    setError(null);
    testMcpStart().then(setStarted, (e) =>
      setError(t(`testing.errors.${errorCode(e)}`, { defaultValue: t("testing.errors.failed") })),
    );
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
        <button type="button" className="settings-button" aria-pressed={on} onClick={on ? turnOff : turnOn}>
          {on ? t("testing.turnOff") : t("testing.turnOn")}
        </button>
      </div>
      {error && (
        <p role="alert" className="settings-error">
          {error}
        </p>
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
              onClick={() => navigator.clipboard.writeText(started.key).then(() => setCopied(true), () => {})}
            >
              {t(copied ? "testing.copied" : "testing.copy")}
            </button>
          </dd>
        </dl>
      )}
    </fieldset>
  );
}
