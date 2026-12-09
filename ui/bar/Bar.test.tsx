// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";
import { hideBar } from "../api/bar";
import type { BarReply, Command } from "../api/interpret";
import i18n from "../i18n";
import { Bar } from "./Bar";

vi.mock("../api/bar", () => ({ hideBar: vi.fn(), fitBarTo: () => () => {} }));

afterEach(() => {
  cleanup();
  vi.mocked(hideBar).mockClear();
});

const command: Command = {
  id: "5f0c7e2e-1c1e-4a1a-9a51-6a3c4b8f0d11",
  module: "homefund",
  action: "expense",
  payload: { amount: 41000, description: "lunch" },
};

function typeAndEnter(text: string) {
  const input = screen.getByRole("textbox", { name: i18n.t("bar.input") });
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: "Enter" });
  return input;
}

test("phrase → thinking → card → Enter confirms the command and closes the bar", async () => {
  let answer: (reply: BarReply) => void = () => {};
  const calls: { cmd: string; args: unknown }[] = [];
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    if (cmd === "interpret") return new Promise((resolve) => (answer = resolve));
  });
  render(<Bar />);

  const input = typeAndEnter("41000 lunch");
  await screen.findByText(i18n.t("bar.thinking"));
  answer({
    kind: "card",
    card: {
      command,
      fields: [
        { name: "amount", value: 41000 },
        { name: "description", value: "lunch" },
      ],
    },
  });
  await screen.findByDisplayValue("lunch");
  fireEvent.keyDown(input, { key: "Enter" });

  await waitFor(() => expect(hideBar).toHaveBeenCalled());
  expect(calls).toEqual([
    { cmd: "interpret", args: { text: "41000 lunch", current: null, module: null } },
    { cmd: "confirm", args: { command } },
  ]);
});

test("choices: picking a module interprets the phrase again for that module", async () => {
  const replies: BarReply[] = [
    { kind: "choices", modules: ["nodex", "wordbook"] },
    { kind: "answer", text: "Saved notes: 3" },
  ];
  const interpreted: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "interpret") {
      interpreted.push(args);
      return replies.shift();
    }
  });
  render(<Bar />);

  typeAndEnter("panels");
  fireEvent.click(await screen.findByRole("button", { name: "wordbook" }));

  await screen.findByText("Saved notes: 3");
  expect(interpreted).toEqual([
    { text: "panels", current: null, module: null },
    { text: "panels", current: null, module: "wordbook" },
  ]);
});

test("queue: a card from the queue waits for Enter; a module that doesn't answer leaves a notice", async () => {
  const calls: string[] = [];
  mockIPC((cmd) => {
    calls.push(cmd);
    if (cmd === "next_queued")
      return { text: "41000 lunch", reply: { kind: "card", card: { command, fields: [] } } };
    if (cmd === "confirm") return "queued";
  });
  render(<Bar />);

  fireEvent.focus(window);
  await screen.findByText(i18n.t("bar.queue.from", { text: "41000 lunch" }));
  expect(calls).toEqual(["next_queued"]);
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });

  const module = i18n.t("homefund.name");
  await screen.findByText(i18n.t("bar.queue.command", { module }));
  await waitFor(() => expect(hideBar).toHaveBeenCalled(), { timeout: 4000 });
});
