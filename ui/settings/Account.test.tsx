// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";
import i18n from "../i18n";
import { Account } from "./Account";

afterEach(cleanup);

test("send the code, sign in, and the account shows the email (RNF-05)", async () => {
  const calls: [string, unknown][] = [];
  mockIPC((cmd, args) => {
    calls.push([cmd, args]);
    if (cmd === "session_status") return { signedIn: false, email: null };
    if (cmd === "login") return { signedIn: true, email: "ana@example.com" };
  });
  render(<Account />);

  fireEvent.change(await screen.findByLabelText(i18n.t("settings.account.email")), {
    target: { value: "ana@example.com" },
  });
  fireEvent.click(screen.getByRole("button", { name: i18n.t("settings.account.sendCode") }));
  fireEvent.change(await screen.findByLabelText(i18n.t("settings.account.code")), {
    target: { value: "123456" },
  });
  fireEvent.click(screen.getByRole("button", { name: i18n.t("settings.account.signIn") }));

  expect(await screen.findByText(i18n.t("settings.account.signedIn", { email: "ana@example.com" }))).toBeTruthy();
  expect(calls).toContainEqual(["send_login_code", { email: "ana@example.com" }]);
  expect(calls).toContainEqual(["login", { email: "ana@example.com", code: "123456" }]);
});
