// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";
import i18n from "../i18n";
import { UpdateReady } from "./UpdateReady";

afterEach(cleanup);

test("an update that is here shows in the window, and only a click installs it, or says why not (RNF-14)", async () => {
  const calls: string[] = [];
  mockIPC(
    (cmd) => {
      calls.push(cmd);
      if (cmd === "update_ready") return null;
      if (cmd === "install_update") throw { code: "busy" };
    },
    { shouldMockEvents: true },
  );
  render(<UpdateReady rail={false} />);
  await act(async () => {});
  expect(screen.queryByRole("button")).toBeNull();

  await act(() => emit("update-ready", "0.1.52"));
  const button = screen.getByRole("button", { name: i18n.t("app.update", { version: "0.1.52" }) });
  expect(calls).not.toContain("install_update");
  fireEvent.click(button);
  expect((await screen.findByRole("alert")).textContent).toBe(i18n.t("settings.errors.busy"));
});
