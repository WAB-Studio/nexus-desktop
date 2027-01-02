// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";
import { invoke } from "../api/invoke";
import { sendJourney } from "../api/log";
import i18n from "../i18n";
import { startJourney } from "./journey";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test("the journey names a click by its i18n key, never by the text on screen, and sends it with the commands", async () => {
  vi.useFakeTimers();
  const sent: string[] = [];
  mockIPC((command, args) => {
    if (command === "log_ui_events")
      sent.push(...(args as { events: { message: string }[] }).events.map((event) => event.message));
    return null;
  });
  startJourney(sendJourney);
  render(
    <>
      <button>{i18n.t("log.clear")}</button>
      <button className="meeting-row">Budget with Ana, $41.000</button>
    </>,
  );

  fireEvent.click(screen.getByText(i18n.t("log.clear")));
  fireEvent.click(screen.getByText(/Budget with Ana/));
  await act(() => invoke("clear_log"));
  await act(() => vi.advanceTimersByTimeAsync(1000));

  const journey = sent.join("\n");
  expect(journey).toContain("click button log.clear");
  expect(journey).toContain("click button .meeting-row");
  expect(journey).toMatch(/clear_log ok \d+ ms/);
  expect(journey).not.toContain("Ana");
});
