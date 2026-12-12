// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";
import { hideBar, openMainWindow } from "../api/bar";
import type { BarReply } from "../api/interpret";
import i18n from "../i18n";
import { Bar } from "./Bar";

const blur = vi.hoisted(() => ({ current: () => {} }));

vi.mock("../api/bar", () => ({
  hideBar: vi.fn(),
  fitBarTo: () => () => {},
  onPhrase: () => Promise.resolve(() => {}),
  onBarBlur: (handler: () => void) => {
    blur.current = handler;
    return Promise.resolve(() => {});
  },
  onBarShown: () => Promise.resolve(() => {}),
  openMainWindow: vi.fn(() => Promise.resolve()),
  barFocusLeftNexus: () => Promise.resolve(true),
  logBarKept: () => Promise.resolve(),
  reportBarState: () => {},
}));

afterEach(() => {
  cleanup();
  vi.mocked(hideBar).mockClear();
  vi.mocked(openMainWindow).mockClear();
});

const answer: BarReply = {
  kind: "answer",
  text: "You spent 1.2M in November.",
  sources: [{ module: "homefund", label: "November movements" }],
};

// A question whose answer Claude writes piece by piece: `send` streams, `finish` resolves the command.
function streamingCore() {
  const core = { calls: [] as string[], send: (_: string) => {}, finish: (_: BarReply) => {} };
  mockIPC((cmd, args) => {
    core.calls.push(cmd);
    if (cmd !== "interpret") return;
    const channel = (args as { onText: Channel<string> }).onText;
    core.send = (piece) => act(() => channel.onmessage(piece));
    return new Promise((resolve) => (core.finish = resolve));
  });
  render(<Bar />);
  const input = screen.getByRole("textbox", { name: i18n.t("bar.input") });
  fireEvent.change(input, { target: { value: "how much did I spend in November?" } });
  fireEvent.keyDown(input, { key: "Enter" });
  return core;
}

test("RF-05: the answer streams into the bar, then the final one shows its source, which opens its app", async () => {
  const core = streamingCore();
  await screen.findByText(i18n.t("bar.thinking"));
  core.send("You spent ");
  core.send("1.2M");
  await screen.findByText("You spent 1.2M");
  expect(screen.queryByText(i18n.t("bar.thinking"))).toBeNull();

  core.finish(answer);
  await screen.findByText("You spent 1.2M in November.");
  expect(screen.queryByRole("textbox", { name: i18n.t("bar.correction") })).toBeNull();
  const group = screen.getByRole("group", { name: i18n.t("bar.sources") });
  const source = i18n.t("bar.source", { module: i18n.t("homefund.name"), label: "November movements" });
  fireEvent.click(within(group).getByRole("button", { name: source }));
  expect(openMainWindow).toHaveBeenCalledWith("homefund");
  expect(hideBar).toHaveBeenCalled();
});

test("RF-05: Esc while the answer streams cancels it and its late reply is dropped", async () => {
  const core = streamingCore();
  await screen.findByText(i18n.t("bar.thinking"));
  core.send("You spent ");
  await screen.findByText("You spent");

  fireEvent.keyDown(document.body, { key: "Escape" });
  await waitFor(() => expect(core.calls).toContain("cancel_interpret"));
  expect(screen.queryByText("You spent")).toBeNull();
  await act(async () => core.finish(answer));
  expect(screen.queryByText("You spent 1.2M in November.")).toBeNull();
  expect(hideBar).not.toHaveBeenCalled();
});

test("RF-05: a click outside leaves an answer on view", async () => {
  const core = streamingCore();
  await screen.findByText(i18n.t("bar.thinking"));
  core.finish(answer);
  await screen.findByText("You spent 1.2M in November.");

  await act(async () => blur.current());
  expect(hideBar).not.toHaveBeenCalled();
  expect(screen.getByText("You spent 1.2M in November.")).toBeTruthy();
});
