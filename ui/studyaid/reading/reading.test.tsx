// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC } from "@tauri-apps/api/mocks";
import { Activity, StrictMode } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import type { ReadingLookup } from "studyaid-client/reading";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { FlowMessage } from "../../api/studyaid";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import ReadingPage from "./ReadingPage";

type Asked = { flow: string; args: { text: string; chapter?: number }; end: Channel<FlowMessage<"reading-lookup">>["onmessage"] };
let asked: Asked[];

beforeEach(async () => {
  asked = [];
  // jsdom has no layout; closed, the keyboard's card is not drawn.
  localStorage.setItem("studyaid.keyboard.open", "off");
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  await i18n.changeLanguage("en");
  mockIPC((cmd, args) => {
    if (cmd === "studyaid_flows") return [];
    if (cmd === "studyaid_run_flow") {
      const { onEvent, ...run } = args as { flow: string; args: Asked["args"]; onEvent: Channel<FlowMessage<"reading-lookup">> };
      asked.push({ ...run, end: onEvent.onmessage });
      return { id: String(asked.length) };
    }
    if (cmd !== "studyaid_request") return null;
    const { path } = (args as { request: { path: string } }).request;
    if (path === "/api/curriculum") return { tracks: [{ id: "ru", name: "Russian", targetLanguage: "ru-RU" }], courses: [] };
    if (path === "/api/reading") return { today: "2026-12-21", sources: [] };
    return { habits: [] };
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  sessionStorage.clear();
  localStorage.clear();
});

const page = (mode: "visible" | "hidden" = "visible") => (
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/reading?track=ru"]}>
          <Activity mode={mode}>
            <ReadingPage />
          </Activity>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>
  </StrictMode>
);
const entry = (text: string, number: number, other: string): FlowMessage<"reading-lookup"> => ({
  kind: "done",
  value: {
    result: { word: { text, language: "ru-RU", ipa: "", meaning: text, examples: [] } },
    sense: { word: "стали", number },
    others: [{ lemma: other, meaning: other, sense: { word: "стали", number: 3 - number } }],
  } satisfies ReadingLookup,
});
const write = async (text: string) => fireEvent.change(await screen.findByRole("textbox", { name: "The sentence you are on" }), { target: { value: text } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

test("a word is looked up once however often its entry shows again, and keeps the sense chosen for the sentence", async () => {
  const { rerender } = render(page());
  await write("Они стали врачами.");
  press("стали");
  press("Look up «стали»");
  await waitFor(() => expect(asked).toHaveLength(1));
  act(() => asked[0].end(entry("сталь", 1, "стать")));
  await screen.findByRole("heading", { name: "сталь" });

  rerender(page("hidden"));
  rerender(page());
  // What a reconnection does.
  await act(() => queryClient.invalidateQueries());
  press("Look up «стали»");
  expect(asked).toHaveLength(1);

  press("стать: стать");
  await waitFor(() => expect(asked[1]?.flow).toBe("reading-sense"));
  act(() => asked[1].end(entry("стать", 2, "сталь")));
  await screen.findByRole("heading", { name: "стать" });
  press("стали");
  press("врачами");
  press("Look up «врачами»");
  await waitFor(() => expect(asked).toHaveLength(3));
  press("врачами");
  press("стали");
  press("Look up «стали»");
  await screen.findByRole("heading", { name: "стать" });
  expect(asked).toHaveLength(3);
});

test("marked words are looked up one at a time, going on after one that fails", async () => {
  render(page());
  fireEvent.click(await screen.findByRole("radio", { name: "Mark and keep reading" }));
  await write("Они стали врачами.");
  for (const word of ["Они", "стали", "врачами"]) {
    press(word);
    press(`Mark «${word}»`);
  }
  press("Look up the marked words");
  await waitFor(() => expect(asked).toHaveLength(1));
  const list = within(screen.getByRole("region", { name: "Marked words" }));
  expect(list.getAllByText("Waiting…")).toHaveLength(2);
  act(() => asked[0].end({ kind: "failed", code: "refused", detail: { status: 503, message: "Not now" } }));
  await list.findByText("Not now");
  await waitFor(() => expect(asked).toHaveLength(2));
  act(() => asked[1].end(entry("стать", 2, "сталь")));
  await waitFor(() => expect(asked.map(({ args }) => args.text)).toEqual(["Они", "стали", "врачами"]));
});
