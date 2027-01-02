// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { mockConvertFileSrc, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import type { ConversationState } from "studyaid-client/api";
import { afterEach, expect, test, vi } from "vitest";
import { fakeFlows } from "../../../testing/fakeFlows";
import { LiveProvider } from "../../data/live";
import { queryClient } from "../../data/query";
import i18n from "../../i18n";
import { ExerciseContext, type ExerciseScreen } from "../contracts";
import Conversation from "./Conversation";

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "wakeLock");
});

test("a turn left without an answer is asked again as it was said, its answer sounds by itself, and the screen stays on meanwhile (RF-34)", async () => {
  await i18n.changeLanguage("en");
  const flows = fakeFlows();
  const talk: ConversationState = {
    language: "en-GB",
    phrases: [],
    busy: false,
    turns: [
      { ts: "1", role: "partner", text: "How was the walk?" },
      { ts: "2", role: "student", text: "It was hard." },
    ],
  };
  const said: string[] = [];
  mockConvertFileSrc("windows");
  mockIPC(
    (command, args) => {
      const { request } = args as { request?: { path: string; body: { text: string } } };
      if (request?.path.endsWith("/conversation")) return structuredClone(talk);
      if (request?.path.endsWith("/speak/voice")) return said.push(request.body.text), { audio: "/api/said/1", credit: null };
      const answer = flows.answer(command, args);
      if (answer !== undefined) return answer;
      return command === "studyaid_link" ? { state: "up" } : command === "studyaid_request" ? [] : null;
    },
    { shouldMockEvents: true },
  );
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const release = vi.fn();
  const wakeLock = { request: vi.fn(async () => ({ release })) };
  Object.defineProperty(navigator, "wakeLock", { value: wakeLock, configurable: true });

  const detail = { exercise: { id: "talk" }, submission: { state: "none" } };
  const drawn = (frozen: boolean) => (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <LiveProvider>
          <ExerciseContext value={{ detail, closed: false, frozen, prepareTurn: async () => ({}) } as unknown as ExerciseScreen}>
            <Conversation />
          </ExerciseContext>
        </LiveProvider>
      </QueryClientProvider>
    </I18nextProvider>
  );
  // No computer: what was said is there, and nothing can be asked.
  const { rerender } = render(drawn(true));
  await screen.findByText("It was hard.");
  const again = () => screen.queryByRole("button", { name: "Try again" });
  const record = () => screen.getByRole<HTMLButtonElement>("button", { name: "Record" });
  expect(again()).toBeNull();
  expect(record().disabled).toBe(true);
  expect(wakeLock.request).not.toHaveBeenCalled();

  rerender(drawn(false));
  expect(record().disabled).toBe(false);
  fireEvent.click(again()!);
  await waitFor(() => expect(flows.sent).toEqual([{ flow: "conversation-turn", args: { exerciseId: "talk" } }]));
  await waitFor(() => expect(record().disabled).toBe(true));
  talk.turns.push({ ts: "3", role: "partner", text: "Hard? How come?" });
  await flows.say("done", { text: "Hard? How come?" });
  await flows.end({ value: null });
  await waitFor(() => expect(said).toEqual(["Hard? How come?"]));
  expect(again()).toBeNull();
  expect(wakeLock.request).toHaveBeenCalled();
  rerender(drawn(true));
  await waitFor(() => expect(release).toHaveBeenCalledTimes(wakeLock.request.mock.calls.length));
});
