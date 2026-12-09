import { useEffect, useState } from "react";
import { onTestMcpChanged, testMcpStatus, type TestMcpStatus } from "../api/testMcp";

/** The test MCP's status, kept current. */
export function useTestMcp() {
  const [status, setStatus] = useState<TestMcpStatus | null>(null);
  useEffect(() => {
    testMcpStatus().then(setStatus, () => {});
    const unlisten = onTestMcpChanged(setStatus);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);
  return status;
}
