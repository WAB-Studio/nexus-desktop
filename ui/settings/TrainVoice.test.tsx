// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";
import type { TrainingState } from "../api/wake";
import i18n from "../i18n";
import { TrainVoice } from "./TrainVoice";

afterEach(cleanup);

const state = (positive: number, negative: number, roomSeconds: number): TrainingState => ({
  positive,
  negative,
  roomSeconds,
  examples: { pos: positive, neg: negative, room: roomSeconds / 2 },
});

function fake(start: TrainingState) {
  const calls: { cmd: string; args: unknown }[] = [];
  mockIPC(
    (cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === "wake_training_state") return start;
      if (cmd === "record_wake_take") return { heard: true, peakDb: -12 };
      if (cmd === "save_wake_take") return start;
    },
    { shouldMockEvents: true },
  );
  return calls;
}

const progress = (n: number, total: number) => i18n.t("settings.train.progress", { n, total });

test("RF-55: resumes where it left off; Enter records and saves, Skip moves on without saving", async () => {
  const calls = fake(state(36, 0, 0));
  render(<TrainVoice onClose={() => {}} />);

  await screen.findByText(progress(37, 150), { exact: false });
  fireEvent.keyDown(window, { key: "Enter" });
  await screen.findByRole("button", { name: i18n.t("settings.train.save") });
  expect(calls.find((c) => c.cmd === "record_wake_take")?.args).toMatchObject({ label: "pos" });

  fireEvent.keyDown(window, { key: "Enter" });
  await screen.findByText(progress(38, 150), { exact: false });
  expect(calls.filter((c) => c.cmd === "save_wake_take")).toHaveLength(1);

  fireEvent.click(screen.getByRole("button", { name: i18n.t("settings.train.skip") }));
  await screen.findByText(progress(39, 150), { exact: false });
  expect(calls.filter((c) => c.cmd === "save_wake_take")).toHaveLength(1);
});

test("RF-55: the last room-noise take trains the personal verifier", async () => {
  const calls = fake(state(150, 60, 30));
  render(<TrainVoice onClose={() => {}} />);

  await screen.findByText(progress(2, 2), { exact: false });
  fireEvent.click(screen.getByRole("button", { name: i18n.t("settings.train.record") }));
  expect((await screen.findByRole("button", { name: i18n.t("settings.train.save") })).hasAttribute("disabled")).toBe(false);
  expect(calls.find((c) => c.cmd === "record_wake_take")?.args).toMatchObject({ label: "room", maxSeconds: 30 });

  fireEvent.click(screen.getByRole("button", { name: i18n.t("settings.train.save") }));
  await screen.findByText(i18n.t("settings.train.done"));
  await waitFor(() => expect(calls.some((c) => c.cmd === "train_wake_verifier")).toBe(true));
});
