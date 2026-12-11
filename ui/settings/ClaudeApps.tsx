import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { localMcp } from "../api/reminders";

/** RF-62: the line that connects Claude Code to Nexus's local MCP, so it can schedule notifications. */
export function ClaudeApps() {
  const { t } = useTranslation();
  const [line, setLine] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    localMcp().then(
      ({ url, key }) => setLine(`claude mcp add --transport http nexus ${url} --header "Authorization: Bearer ${key}"`),
      () => setFailed(true),
    );
  }, []);
  return (
    <fieldset className="settings-group">
      <legend>{t("reminders.claudeApps.legend")}</legend>
      <p className="settings-hint">{t("reminders.claudeApps.hint")}</p>
      {failed && (
        <p className="settings-error" role="alert">
          {t("reminders.claudeApps.failed")}
        </p>
      )}
      {line && (
        <div className="settings-row">
          <code>{line}</code>
          <button
            type="button"
            className="settings-button"
            onClick={() => navigator.clipboard.writeText(line).then(() => setCopied(true))}
          >
            {t(copied ? "reminders.claudeApps.copied" : "reminders.claudeApps.copy")}
          </button>
        </div>
      )}
    </fieldset>
  );
}
