// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";
import i18n from "../i18n";
import { Settings } from "./Settings";

afterEach(cleanup);

test("choosing Dark sends it to the core and the choice stays (RF-50)", async () => {
  const calls: [string, unknown][] = [];
  mockIPC((cmd, args) => {
    calls.push([cmd, args]);
    if (cmd === "settings") return { shortcut: "Ctrl+Alt+Space", language: "system", accent: null, theme: "system" };
  });
  localStorage.setItem("settings.section", "general");
  render(<Settings />);

  const theme = (await screen.findByLabelText(i18n.t("settings.theme"))) as HTMLSelectElement;
  expect(theme.value).toBe("system");
  fireEvent.change(theme, { target: { value: "dark" } });

  expect(theme.value).toBe("dark");
  // Saves queue one after another, so it reaches the core a moment later.
  await waitFor(() => expect(calls).toContainEqual(["set_theme", { theme: "dark" }]));

});
