import { useTranslation } from "react-i18next";
import { useTestMcp } from "./useTestMcp";
import "./testing.css";

/** RNF-07: visible in the window for as long as the test MCP is on. */
export function TestMcpBadge() {
  const { t, i18n } = useTranslation();
  const status = useTestMcp();
  if (!status?.on || status.expiresAtMs === null) return null;
  const time = new Intl.DateTimeFormat(i18n.language, { timeStyle: "short" }).format(status.expiresAtMs);
  const text = t("testing.on", { time });
  // With the sidebar as icons only or hidden, the full text is the tooltip and the pill keeps a short word.
  return (
    <p className="test-mcp-badge" role="status" title={text}>
      <span className="sidebar-label">{text}</span>
      <span className="test-mcp-short" aria-hidden>
        {t("testing.short")}
      </span>
    </p>
  );
}
