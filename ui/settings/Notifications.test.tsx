// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";
import i18n from "../i18n";
import { Notifications } from "./Notifications";

afterEach(cleanup);

test("switching off the meeting prompt saves it, and a mute says until when (RF-47)", async () => {
  const calls: [string, unknown][] = [];
  mockIPC(
    (cmd, args) => {
      calls.push([cmd, args]);
      if (cmd === "notification_settings")
        return { kinds: [{ kind: "meetings.prompt", on: true }], muted: "until_on" };
    },
    { shouldMockEvents: true },
  );
  render(<Notifications save={(_, call) => call().then(() => {})} />);

  const prompt = await screen.findByRole("switch", { name: i18n.t("notifications.kinds.meetings.prompt") });
  fireEvent.click(prompt);

  expect(calls).toContainEqual(["set_notification_kind", { kind: "meetings.prompt", on: false }]);
  expect(screen.getByRole("status").textContent).toContain(i18n.t("notifications.mutedUntilOn"));
});
