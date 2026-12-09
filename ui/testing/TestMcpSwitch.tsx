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
    <section className="test-mcp" aria-labelledby="test-mcp-title">
      <h2 id="test-mcp-title">{t("testing.title")}</h2>
      <p className="test-mcp-description">{t("testing.description")}</p>
      <button type="button" className="test-mcp-button" aria-pressed={on} onClick={on ? turnOff : turnOn}>
        {on ? t("testing.turnOff") : t("testing.turnOn")}
      </button>
      {error && <p role="alert">{error}</p>}
      {on && started && (
        <dl className="test-mcp-access">
          <dt>{t("testing.address")}</dt>
          <dd>
            <code>{started.url}</code>
          </dd>
          <dt>{t("testing.key")}</dt>
          <dd>
            <code>{started.key}</code>{" "}
            <button type="button" className="test-mcp-button" onClick={() => navigator.clipboard.writeText(started.key)}>
              {t("testing.copy")}
            </button>
          </dd>
        </dl>
      )}
    </section>
  );
}
