// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import type { ExerciseDetail } from "studyaid-client/api";
import type { LearnState, LessonCaseView } from "studyaid-client/learn";
import { afterEach, beforeAll, expect, test } from "vitest";
import type { FlowMessage } from "../../../api/studyaid";
import { keys } from "../../data/client";
import { LiveProvider } from "../../data/live";
import { queryClient } from "../../data/query";
import i18n from "../../i18n";
import { ExerciseContext, type ExerciseScreen } from "../contracts";
import Lesson from "./Lesson";

beforeAll(() => i18n.changeLanguage("en"));
afterEach(() => {
  cleanup();
  queryClient.clear();
  sessionStorage.clear();
});

type Message = FlowMessage<"lesson-answer">;

const learn = (more: Partial<LessonCaseView> = {}): LearnState => ({
  order: "learn",
  phase: "learn",
  explanation: "shown",
  attempted: false,
  lesson: {
    blocks: [
      {
        heading: "Goals",
        body: "What for.",
        items: [
          {
            id: "i1",
            done: false,
            cases: [{ prompt: "It is an ___.", input: "text", status: "open", hint: null, missing: null, answered: null, answer: null, reason: null, ...more }],
          },
        ],
      },
    ],
    practised: false,
    criterion: { question: "How do you tell?", accepted: false, attempts: [], canStart: false },
  },
});

/** The lesson on screen; the flows asked for, and how to end one. */
async function open(running: unknown[] = []) {
  const sent: unknown[] = [];
  const judging: Channel<Message>[] = [];
  mockIPC(
    (command, args) => {
      if (command === "studyaid_link") return { state: "up" };
      if (command === "studyaid_flows") return running;
      if (command === "studyaid_request") return [];
      const { onEvent, ...asked } = (args ?? {}) as { onEvent: Channel<Message> };
      if (command !== "studyaid_run_flow" && command !== "studyaid_watch_flow") return null;
      sent.push(asked);
      judging.push(onEvent);
      return { id: "1" };
    },
    { shouldMockEvents: true },
  );
  const detail = { exercise: { id: "goals" }, learn: learn() } as ExerciseDetail;
  queryClient.setQueryData(keys.exercise("goals"), detail);
  const draw = () => (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <LiveProvider>
          <MemoryRouter>
            <ExerciseContext value={{ detail } as ExerciseScreen}>
              <Lesson lesson={queryClient.getQueryData<ExerciseDetail>(keys.exercise("goals"))!.learn.lesson!} />
            </ExerciseContext>
          </MemoryRouter>
        </LiveProvider>
      </QueryClientProvider>
    </I18nextProvider>
  );
  const { rerender } = render(draw());
  await act(async () => {});
  const end = async (message: Message) => {
    await act(async () => judging.at(-1)!.onmessage(message));
    rerender(draw());
  };
  return { sent, end };
}
const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Your answer" });

test("an answer that is cut spends nothing: it says so, and the text is there to send again", async () => {
  const { sent, end } = await open();
  fireEvent.change(box(), { target: { value: "outcome" } });
  fireEvent.submit(box());
  await act(async () => {});
  expect(sent).toEqual([{ flow: "lesson-answer", args: { exerciseId: "goals", item: "i1", answer: "outcome" } }]);
  await waitFor(() => expect(box().readOnly).toBe(true));
  // A second Enter while it is judged.
  fireEvent.submit(box());
  await end({ kind: "failed", code: "refused", detail: { status: 409, message: "It was cut. Send it again." } });
  screen.getByText("It was cut. Send it again.");
  expect(box().value).toBe("outcome");
  fireEvent.submit(box());
  await act(async () => {});
  expect(sent).toHaveLength(2);
  await end({ kind: "done", value: learn({ status: "right", answered: "outcome", reason: "It says what for." }) });
  screen.getByText("Right");
  expect(screen.queryByRole("textbox", { name: "Your answer" })).toBeNull();
});

test("one being judged when the window was closed is waited for, not sent again", async () => {
  const { sent, end } = await open([
    { id: "7", flow: "lesson-answer", args: { exerciseId: "goals", item: "i1", answer: "feature" }, background: false, startedMs: 0 },
  ]);
  expect(sent).toEqual([{ id: "7" }]);
  await end({ kind: "done", value: learn({ status: "retry", answered: "feature", hint: "What does it describe?" }) });
  screen.getByText("Not yet. What does it describe?");
  expect(box().value).toBe("feature");
});
