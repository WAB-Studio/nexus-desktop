// @vitest-environment jsdom
// Where a scene shows, and where it must not: the drawing itself is stood in for by its name.
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import type { Exercise } from "studyaid-client/api";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { forgetKept } from "../../common/kept";
import { LiveProvider } from "../data/live";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import Manual from "../manual/Manual";
import Rest from "../rest/Rest";

vi.mock("./Capybara", () => ({
  Capybara: ({ scene, phase, onEnd }: { scene: string; phase?: string; onEnd?: () => void }) => (
    <button data-testid="scene" onClick={onEnd}>
      {[scene, phase].filter(Boolean).join(" ")}
    </button>
  ),
}));

beforeAll(() => void i18n.changeLanguage("en"));
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const within = (children: ReactNode) => (
  <I18nextProvider i18n={i18n}>
    <QueryClientProvider client={queryClient}>
      <LiveProvider>
        <MemoryRouter>{children}</MemoryRouter>
      </LiveProvider>
    </QueryClientProvider>
  </I18nextProvider>
);
/** A core whose server answers `answers`, by path. */
const serve = (answers: Record<string, unknown> = {}) =>
  mockIPC(
    (cmd, args) => {
      if (cmd === "studyaid_link") return { state: "up" };
      if (cmd === "studyaid_flows") return [];
      if (cmd === "studyaid_request") return { "/api/notifications/recent": [], ...answers }[(args as { request: { path: string } }).request.path] ?? null;
    },
    { shouldMockEvents: true },
  );
const scene = () => screen.queryByTestId("scene")?.textContent;
const end = () => fireEvent.click(screen.getByTestId("scene"));

/** A break whose scene is the `n`th of those it may be. */
const rest = (n: number) => {
  cleanup();
  queryClient.clear();
  vi.spyOn(Math, "random").mockReturnValue((n + 0.5) / 14);
  serve({ "/api/rest-advice?exercise=loops": { suggest: false, breakUntil: new Date(Date.now() + 60_000).toISOString() } });
  render(within(<Rest exercise={{ id: "loops", status: "pending" } as Exercise}>The exercise</Rest>));
  return screen.findByRole("timer");
};
const over = () => act(() => vi.advanceTimersByTimeAsync(61_000));

test("the break: the bird stays until the clock ends, flies off, the orange falls once, and then it looks about", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let dark = false;
  let change = () => {};
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return dark;
    },
    addEventListener: (_: string, listener: () => void) => void (change = listener),
    removeEventListener() {},
  }));
  forgetKept();
  await rest(0);
  expect(scene()).toBe("bird doze");
  // Night falls on the bird with no more ado: it would vanish.
  dark = true;
  act(() => change());
  expect(scene()).toBe("bird doze");
  await over();
  expect(scene()).toBe("bird");
  end();
  expect(scene()).toBe("orange");
  end();
  expect(scene()).toBe("look");
  dark = false;
  act(() => change());
  expect(scene()).toBe("look");
  dark = true;
  act(() => change());
  expect(scene()).toBe("dusk");
  end();
  expect(scene()).toBe("look");
});

test("a break is the same one while it lasts and another the next time, and what it puts on stays on", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  forgetKept();
  await rest(0);
  await rest(5);
  expect(scene()).toBe("bird doze");
  await over();
  // The bird is not among them now.
  await rest(0);
  expect(scene()).toBe("book");
  end();
  expect(scene()).toBe("look");
  // After a while it does it again.
  end();
  expect(scene()).toBe("book");
  await over();
  await rest(3);
  expect(scene()).toBe("headband worn");
  await over();
  end();
  expect(scene()).toBe("headband");
});

test("an empty manual is being written only while the news of that one say so", async () => {
  serve({ "/api/manual/go/1": null });
  render(within(<Manual track="go" level={1} />));
  await screen.findByText("This course has no manual yet.");
  const news = (id: number, type: string, level: number) =>
    act(() => emit("studyaid-news", { event: type, data: { id, type, track: "go", level, ts: "2026-12-31T10:00:00Z" } }));
  await news(1, "manual_writing", 2);
  expect(scene()).toBeUndefined();
  await news(2, "manual_writing", 1);
  screen.getByText("The manual of this course is being written.");
  expect(scene()).toBe("writes write");
  await news(3, "manual_failed", 1);
  expect(scene()).toBeUndefined();
});
