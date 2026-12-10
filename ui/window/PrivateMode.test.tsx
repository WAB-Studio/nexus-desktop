// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";
import i18n from "../i18n";
import { PrivateMode } from "./PrivateMode";

afterEach(cleanup);

test("turning private mode on during a recording asks, and keeping the recording turns it on (RF-44)", async () => {
  const calls: [string, unknown][] = [];
  mockIPC(
    (cmd, args) => {
      calls.push([cmd, args]);
      if (cmd === "private_mode") return { on: false, untilMs: null };
      if (cmd === "set_private_mode") {
        const { stopRecording } = args as { stopRecording?: boolean };
        if (stopRecording === undefined) throw { code: "recording" };
        return { on: true, untilMs: null };
      }
    },
    { shouldMockEvents: true },
  );
  render(<PrivateMode />);

  fireEvent.click(await screen.findByRole("button", { name: i18n.t("privateMode.name") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("privateMode.length.until_off") }));
  fireEvent.click(await screen.findByRole("button", { name: i18n.t("privateMode.ask.keep") }));

  expect(await screen.findByText(i18n.t("privateMode.untilOff"))).toBeTruthy();
  expect(calls).toContainEqual(["set_private_mode", { length: "until_off", stopRecording: false }]);
});
