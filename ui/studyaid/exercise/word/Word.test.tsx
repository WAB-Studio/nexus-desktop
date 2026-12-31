// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC } from "@tauri-apps/api/mocks";
import { Activity, StrictMode } from "react";
import { I18nextProvider } from "react-i18next";
import { expect, test } from "vitest";
import type { FlowMessage } from "../../../api/studyaid";
import { queryClient } from "../../data/query";
import i18n from "../../i18n";
import { ExerciseContext, type ExerciseScreen } from "../contracts";
import Word from "./Word";

test("a word of an exercise is looked up once however often its card shows again, and is saved with its sentence", async () => {
  await i18n.changeLanguage("en");
  const asked: { flow: string; args: object; end: Channel<FlowMessage<"lookup">>["onmessage"] }[] = [];
  const saved: unknown[] = [];
  mockIPC((command, args) => {
    if (command === "studyaid_flows") return [];
    if (command === "studyaid_run_flow") {
      const { onEvent, ...run } = args as { flow: string; args: object; onEvent: Channel<FlowMessage<"lookup">> };
      asked.push({ ...run, end: onEvent.onmessage });
      return { id: "1" };
    }
    if (command !== "studyaid_request") return null;
    const { path, body } = (args as { request: { path: string; body: unknown } }).request;
    if (path === "/api/cards") saved.push(body);
    return null;
  });
  const exercise = { track: "ru", topics: [{ id: "verbs", role: "main" }] };
  const word = { text: "стали", context: "Они стали врачами." };
  const card = (mode: "visible" | "hidden") => (
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <ExerciseContext value={{ detail: { exercise } } as unknown as ExerciseScreen}>
            <Activity mode={mode}>
              <Word word={word} />
            </Activity>
          </ExerciseContext>
        </QueryClientProvider>
      </I18nextProvider>
    </StrictMode>
  );
  const { rerender } = render(card("visible"));
  await waitFor(() => expect(asked).toHaveLength(1));
  expect(asked[0]).toMatchObject({ flow: "lookup", args: { ...word, track: "ru" } });
  act(() => asked[0].end({ kind: "done", value: { word: { text: "стать", language: "ru-RU", ipa: "", meaning: "become", examples: [] } } }));
  await screen.findByRole("heading", { name: "стать" });

  rerender(card("hidden"));
  rerender(card("visible"));
  // What a reconnection does.
  await act(() => queryClient.invalidateQueries());
  expect(asked).toHaveLength(1);

  fireEvent.click(screen.getByRole("button", { name: "Save word" }));
  await screen.findByText("Saved for review");
  expect(saved).toEqual([{ source: "lookup", ...word, track: "ru", topic: "verbs" }]);
});
