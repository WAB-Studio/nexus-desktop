// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";
import type { BarReply, Card } from "../api/interpret";
import i18n from "../i18n";
import { DeliveryEditor } from "./DeliveryEditor";

afterEach(cleanup);

const card = (description: string): Card => ({
  command: {
    id: "5f0c7e2e-1c1e-4a1a-9a51-6a3c4b8f0d11",
    module: "homefund",
    action: "expense",
    payload: { amount: 41000, description },
  },
  labels: {},
  fields: [{ name: "description", value: description }],
  formats: {},
});

test("one correction at a time, and Accept sends the delivery once (RF-12)", async () => {
  let answer: (reply: BarReply) => void = () => {};
  let delivered: () => void = () => {};
  const calls: string[] = [];
  mockIPC((cmd) => {
    calls.push(cmd);
    if (cmd === "interpret") return new Promise((resolve) => (answer = resolve));
    if (cmd === "confirm") return new Promise<void>((resolve) => (delivered = resolve));
    if (cmd === "card_problems") return { canSave: true, missing: [], amounts: {}, splitsGap: null, currency: null };
  });
  const onAccepted = vi.fn();
  render(<DeliveryEditor card={card("lunch")} onAccepted={onAccepted} onClose={() => {}} />);

  const input = screen.getByRole("textbox", { name: i18n.t("inbox.correction") });
  fireEvent.change(input, { target: { value: "it was dinner" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await screen.findByText(i18n.t("inbox.thinking"));
  fireEvent.keyDown(input, { key: "Enter" });
  answer({ kind: "card", card: card("dinner") });
  await screen.findByDisplayValue("dinner");

  const accept = screen.getByRole("button", { name: i18n.t("inbox.accept") });
  fireEvent.click(accept);
  await waitFor(() => expect((accept as HTMLButtonElement).disabled).toBe(true));
  fireEvent.click(accept);
  delivered();
  await waitFor(() => expect(onAccepted).toHaveBeenCalled());
  expect(calls.filter((cmd) => cmd === "interpret")).toHaveLength(1);
  expect(calls.filter((cmd) => cmd === "confirm")).toHaveLength(1);
});
