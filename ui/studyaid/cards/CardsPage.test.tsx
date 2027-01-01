// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Channel } from "@tauri-apps/api/core";
import { mockConvertFileSrc, mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import type { DueCard } from "studyaid-client/api";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { FlowMessage } from "../../api/studyaid";
import { standInForLayers } from "../../common/browserLayers";
import { keys } from "../data/client";
import { LiveProvider } from "../data/live";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import CardsPage from "./CardsPage";

beforeAll(async () => {
  mockConvertFileSrc("windows");
  await i18n.changeLanguage("en");
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  sessionStorage.clear();
});

const card = (id: string, more: Partial<DueCard> = {}): DueCard => ({
  id,
  front: id,
  back: `what ${id} means`,
  track: "english",
  source: "lookup",
  language: "en-US",
  mode: "recall",
  isNew: false,
  ...more,
});

/** The page over a server with `queue`, which the test changes; what is sent to it. */
function open(queue: DueCard[], lost = 0) {
  const sent: unknown[] = [];
  const judging: Channel<FlowMessage<"card-use">>[] = [];
  mockIPC(
    (cmd, args) => {
      if (cmd === "studyaid_link") return { state: "up" };
      if (cmd === "studyaid_flows") return [];
      if (cmd === "studyaid_run_flow") {
        const { flow, args: asked, onEvent } = args as { flow: string; args: unknown; onEvent: Channel<FlowMessage<"card-use">> };
        sent.push([flow, asked]);
        judging.push(onEvent);
        return { id: "1" };
      }
      if (cmd !== "studyaid_request") return;
      const { method, path, body } = (args as { request: { method: string; path: string; body: unknown } }).request;
      if (path === "/api/cards/due") return { cards: [...queue], due: queue.length, minutes: 1 };
      if (method === "GET") return [];
      sent.push([path, body]);
      if (lost-- > 0) throw { code: "unreachable" };
      queue.shift();
      return null;
    },
    { shouldMockEvents: true },
  );
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <LiveProvider>
          <MemoryRouter>
            <CardsPage />
          </MemoryRouter>
        </LiveProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  );
  return { sent, judging };
}

test("a card being used stays, with its sentence, while the queue changes and until its verdict is read", async () => {
  const queue = [card("bank", { mode: "use" }), card("tree")];
  const { sent, judging } = open(queue);
  const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Use it in a sentence" });
  await screen.findByRole("heading", { name: "bank" });
  fireEvent.change(box(), { target: { value: "We sat in the bank." } });
  // Another PC reviewed it.
  queue.shift();
  await act(() => queryClient.invalidateQueries({ queryKey: keys.cardsDue }));
  expect(box().value).toBe("We sat in the bank.");

  fireEvent.click(screen.getByRole("button", { name: "Check" }));
  await waitFor(() => expect(judging).toHaveLength(1));
  act(() => judging[0].onmessage({ kind: "done", value: { prompt: "Look at the preposition." } }));
  await screen.findByText("Look at the preposition.");
  fireEvent.change(box(), { target: { value: "We sat on the bank." } });
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await waitFor(() => expect(judging).toHaveLength(2));
  act(() => judging[1].onmessage({ kind: "done", value: { grade: "good", corrected: "We sat on the bank.", why: "Right." } }));
  await screen.findByText("Right.");
  expect(box().readOnly).toBe(true);
  expect(sent).toEqual([
    ["card-use", { cardId: "bank", text: "We sat in the bank." }],
    ["card-use", { cardId: "bank", text: "We sat on the bank." }],
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await screen.findByRole("heading", { name: "tree" });
});

test("a review whose answer was lost is the same one when it is sent again, and the next card has another", async () => {
  const { sent } = open([card("bank"), card("tree")], 1);
  const good = async (times: number) => {
    fireEvent.click(await screen.findByRole("button", { name: "Good" }));
    await waitFor(() => expect(sent).toHaveLength(times));
  };
  fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));
  await good(1);
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Good" }).disabled).toBe(false));
  await good(2);
  await screen.findByRole("heading", { name: "tree" });
  fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));
  await good(3);
  const [first, again, next] = sent.map((sent) => (sent as [string, { key: string }])[1].key);
  expect(again).toBe(first);
  expect(next).not.toBe(first);
});

test("a card counts as heard only if something could say it", async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValueOnce();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const listen = { mode: "listen", listen: "We sat on the bank." } as const;
  const { sent } = open([card("bank", listen), card("tree", listen)]);
  await screen.findByRole("heading", { name: "Listen" });
  // Neither the app's voice nor, in jsdom, Windows' can say the next one.
  play.mockRejectedValue(new DOMException("no source", "NotSupportedError"));
  for (const front of ["bank", "tree"]) {
    fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));
    await screen.findByRole("heading", { name: front });
    fireEvent.click(screen.getByRole("button", { name: "Good" }));
    await waitFor(() => expect(sent.at(-1)).toEqual([`/api/cards/${front}/review`, expect.anything()]));
    if (front === "bank") await screen.findByText("This card cannot be played here, so it is shown instead.");
  }
  expect(sent.map((sent) => (sent as unknown[])[1])).toEqual([
    { key: expect.any(String), rating: 3, mode: "listen" },
    { key: expect.any(String), rating: 3, mode: "recall" },
  ]);
});

test("the capybara puts the last card away only when some was reviewed", async () => {
  const last = () => screen.queryByRole("img", { name: /last card/ });
  standInForLayers();
  open([card("bank")]);
  fireEvent.click(await screen.findByRole("button", { name: "Remove card" }));
  fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
  await screen.findByText("All done for today.");
  expect(last()).toBeNull();
  cleanup();
  queryClient.clear();
  open([card("tree")]);
  fireEvent.click(await screen.findByRole("button", { name: "Show answer" }));
  fireEvent.click(await screen.findByRole("button", { name: "Good" }));
  await screen.findByText("All done for today.");
  expect(last()).toBeTruthy();
});
