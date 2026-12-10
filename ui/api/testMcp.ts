// The test MCP's switch and indicator (RF-43, RNF-07). Types mirror `testing` in Rust.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface TestMcpStatus {
  on: boolean;
  url: string | null;
  /** Unix ms when it turns itself off. */
  expiresAtMs: number | null;
}

/** The key comes only here; it is never shown again. */
export interface TestMcpStarted {
  url: string;
  key: string;
  expiresAtMs: number;
}

export const testMcpStart = (discardPending = false) =>
  invoke<TestMcpStarted>("test_mcp_start", { discardPending });

export const testMcpStop = () => invoke<void>("test_mcp_stop");

export const testMcpStatus = () => invoke<TestMcpStatus>("test_mcp_status");

export const onTestMcpChanged = (handler: (status: TestMcpStatus) => void) =>
  listen<TestMcpStatus>("test-mcp-changed", (event) => handler(event.payload));
