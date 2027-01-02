// @vitest-environment jsdom
import { mockIPC } from "@tauri-apps/api/mocks";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { expect, test, vi } from "vitest";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import { SLOW } from "../voice/sound";
import { Player } from "./Player";

test("slower is heard as soon as it is pressed: what was played and has stopped plays again, at the other speed", async () => {
  await i18n.changeLanguage("en");
  mockIPC(() => null, { shouldMockEvents: true });
  const rates: number[] = [];
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue();
  // Its `paused` is always true here: each sound has ended by the next press.
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async function (this: HTMLMediaElement) {
    rates.push(this.playbackRate);
  });
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <Player sound={async () => "/a.mp3"} language={null} heard={() => Promise.reject(new Error("not asked"))} />
      </QueryClientProvider>
    </I18nextProvider>,
  );
  const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
  // Nothing plays before it is asked for.
  await press("Slower");
  expect(rates).toEqual([]);
  await press("Listen");
  await press("Slower");
  await press("Slower");
  expect(rates).toEqual([SLOW, 1, SLOW]);
});
