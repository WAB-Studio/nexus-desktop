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
  // With the sidebar as icons only, its text hides like the entries' labels and the pill stays as a tooltip.
  return (
    <p className="test-mcp-badge" role="status" title={text}>
      <span className="sidebar-label">{text}</span>
    </p>
  );
}
