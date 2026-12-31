// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";
import type { ClaudeCode } from "../api/settings";
import i18n from "../i18n";
import { Settings } from "./Settings";

afterEach(cleanup);

const code = (version: string | null, more: Partial<ClaudeCode> = {}): ClaudeCode => ({
  version: version && `2.1.${version}`,
  models: ["haiku", "sonnet", "opus", "fable"].map((family) => ({ family, version: version && "5.5" })),
  updating: false,
  failed: false,
  ...more,
});

function open(section: string, claudeAutoUpdate = true) {
  const calls: string[] = [];
  mockIPC(
    (cmd) => {
      calls.push(cmd);
      if (cmd === "settings") return { claudeModel: "opus", claudeAutoUpdate, version: "1.0.0" };
      if (cmd === "claude_code") return new Promise((answer) => setTimeout(() => answer(code(null)), 20));
      if (cmd === "local_mcp") return { url: "", key: "" };
      if (cmd === "rules_files") return [];
      if (cmd === "check_update") return { version: null, installFailed: false, diskFull: false };
    },
    { shouldMockEvents: true },
  );
  localStorage.setItem("settings.section", section);
  render(<Settings />);
  return calls;
}

test("the picker offers the families, then the version each one is once Claude Code answers (RF-40)", async () => {
  open("claude");
  const picker = await screen.findByRole("combobox", { name: i18n.t("settings.claudeModel") });
  fireEvent.click(picker);
  const labels = () => screen.getAllByRole("option").map((option) => option.textContent);
  await waitFor(() => expect(labels()).toEqual(["Haiku", "Sonnet", "Opus", "Fable"]));

  await act(() => emit("claude-code-changed", code("345")));
  expect(labels()[2]).toBe(i18n.t("settings.modelToday", { name: "Opus", version: "5.5" }));
  expect(picker.textContent).toBe(labels()[2]);
});

test("Claude Code is updated by hand only when Nexus doesn't, or when it failed (RF-40)", async () => {
  const asked = open("system");
  await screen.findByRole("switch", { name: i18n.t("settings.claudeAutoUpdate"), checked: true });
  const button = () => screen.queryByRole("button", { name: i18n.t("settings.claudeUpdate") });
  expect(button()).toBeNull();
  // It says so while its first answer is still on the way.
  await waitFor(() => expect(asked).toContain("claude_code"));
  await act(() => emit("claude-code-changed", code("345", { failed: true })));
  await new Promise((later) => setTimeout(later, 40));
  expect(screen.getByText(i18n.t("settings.claudeUpdateFailed"))).toBeTruthy();
  expect(button()).toBeTruthy();
  cleanup();

  const calls = open("system", false);
  fireEvent.click(await screen.findByRole("button", { name: i18n.t("settings.claudeUpdate") }));
  await waitFor(() => expect(calls).toContain("update_claude_code"));
});
