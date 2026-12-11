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

function fake(start: TrainingState, saved = start) {
  const calls: { cmd: string; args: unknown }[] = [];
  mockIPC(
    (cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === "wake_training_state") return start;
      if (cmd === "record_wake_take") return { heard: true, peakDb: -12 };
      if (cmd === "save_wake_take") return saved;
    },
    { shouldMockEvents: true },
  );
  return calls;
}

const progress = (n: number, total: number) => i18n.t("settings.train.progress", { n, total });

test("RF-55: a session is about 30 takes and resumes where it left off; Enter saves, Skip moves on", async () => {
  // 36 of 150 with the word, none without it: the session rounds up to 40 with the word and 20 without, plus room.
  const calls = fake(state(36, 0, 0));
  render(<TrainVoice onClose={() => {}} />);

  await screen.findByText(progress(1, 4 + 20 + 1), { exact: false });
  fireEvent.keyDown(window, { key: "Enter" });
  await screen.findByRole("button", { name: i18n.t("settings.train.save") });
  expect(calls.find((c) => c.cmd === "record_wake_take")?.args).toMatchObject({ label: "pos" });

  fireEvent.keyDown(window, { key: "Enter" });
  await screen.findByText(progress(2, 25), { exact: false });
  expect(calls.filter((c) => c.cmd === "save_wake_take")).toHaveLength(1);

  fireEvent.click(screen.getByRole("button", { name: i18n.t("settings.train.skip") }));
  await screen.findByText(progress(3, 25), { exact: false });
  expect(calls.filter((c) => c.cmd === "save_wake_take")).toHaveLength(1);
});

test("RF-55: a fresh start is 20 takes with the word, 10 without and the room", async () => {
  fake(state(0, 0, 0));
  render(<TrainVoice onClose={() => {}} />);
  await screen.findByText(progress(1, 31), { exact: false });
});

test("RF-55: stopping early still trains on what was recorded", async () => {
  const calls = fake(state(0, 0, 0));
  const closed: boolean[] = [];
  render(<TrainVoice onClose={() => closed.push(true)} />);

  fireEvent.click(await screen.findByRole("button", { name: i18n.t("settings.train.record") }));
  fireEvent.click(await screen.findByRole("button", { name: i18n.t("settings.train.save") }));
  await screen.findByText(progress(2, 31), { exact: false });
  fireEvent.keyDown(window, { key: "Escape" });

  expect(closed).toEqual([true]);
  await waitFor(() => expect(calls.some((c) => c.cmd === "train_wake_verifier")).toBe(true));
});

test("RF-55: the last room-noise take trains the verifier; 30 more are offered, not required", async () => {
  const calls = fake(state(20, 10, 0), state(20, 10, 30));
  render(<TrainVoice onClose={() => {}} />);

  await screen.findByText(progress(1, 1), { exact: false });
  fireEvent.click(screen.getByRole("button", { name: i18n.t("settings.train.record") }));
  expect((await screen.findByRole("button", { name: i18n.t("settings.train.save") })).hasAttribute("disabled")).toBe(false);
  expect(calls.find((c) => c.cmd === "record_wake_take")?.args).toMatchObject({ label: "room", maxSeconds: 30 });

  fireEvent.click(screen.getByRole("button", { name: i18n.t("settings.train.save") }));
  await screen.findByText(i18n.t("settings.train.done"));
  await waitFor(() => expect(calls.some((c) => c.cmd === "train_wake_verifier")).toBe(true));

  fireEvent.click(screen.getByRole("button", { name: i18n.t("settings.train.more", { n: 30 }) }));
  await screen.findByText(progress(1, 30), { exact: false });
});
