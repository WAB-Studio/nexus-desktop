// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import type { Exercise, RestAdvice } from "studyaid-client/api";
import { afterEach, beforeAll, expect, test } from "vitest";
import type { Break } from "../../api/studyaidRest";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import Rest from "./Rest";

beforeAll(() => void i18n.changeLanguage("en"));
afterEach(() => {
  cleanup();
  queryClient.clear();
});

/** What the core was told of the break, in order. */
let told: (Break | null)[] = [];

const open = (advice: () => RestAdvice) => {
  told = [];
  mockIPC((cmd, args) => {
    if (cmd === "studyaid_break") return void told.push((args as { rest: Break | null }).rest);
    return (args as { request: { method: string } }).request.method === "GET" ? advice() : null;
  });
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <Rest exercise={{ id: "loops", status: "pending" } as Exercise}>The exercise</Rest>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
};

test("without an answer the student goes in", async () => {
  open(() => {
    throw { code: "unreachable" };
  });
  await screen.findByText("The exercise");
  expect(told).toEqual([]);
});

test("a break goes on whatever the server says meanwhile, and only the student ends it", async () => {
  let advice: RestAdvice = { suggest: true, level: 1, minutes: 5, reason: "An hour.", stopForToday: false, signals: {} };
  open(() => advice);
  fireEvent.click(await screen.findByRole("button", { name: "Take a break" }));
  advice = { suggest: false, breakUntil: null };
  await act(() => queryClient.invalidateQueries());
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(screen.getByRole("timer").textContent).toMatch(/^0[45]:\d\d$/);
  expect(screen.queryByText("The exercise")).toBeNull();
  // The core says its end, unless they don't wait for it.
  expect(told).toEqual([expect.objectContaining({ exerciseId: "loops", line: "Your break is over" })]);
  fireEvent.click(screen.getByRole("button", { name: "Start now" }));
  expect(told.at(-1)).toBeNull();
  await screen.findByText("The exercise");
});
