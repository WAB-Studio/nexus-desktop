// @vitest-environment jsdom
// Where a scene shows, and where it must not: the drawing itself is stood in for by its name.
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import type { CurriculumProposal, Exercise } from "studyaid-client/api";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { forgetKept } from "../../common/kept";
import { LiveProvider } from "../data/live";
import { queryClient } from "../data/query";
import { CourseCame } from "../designer/CourseCame";
import i18n from "../i18n";
import { farewell, Join } from "../Join";
import Manual from "../manual/Manual";
import { CameOut } from "../people/CameOut";
import { NameIt } from "../rest/NameIt";
import Rest from "../rest/Rest";

vi.mock("./Capybara", () => ({
  Capybara: ({ scene, phase, count, seen, onEnd }: { scene: string; phase?: string; count?: number; seen?: boolean; onEnd?: () => void }) => (
    <button data-testid="scene" onClick={onEnd}>
      {[scene, phase, count, seen && "seen"].filter(Boolean).join(" ")}
    </button>
  ),
}));

beforeAll(() => void i18n.changeLanguage("en"));
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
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
  serve({ "/api/rest-advice?exercise=loops": { suggest: false, breakUntil: new Date(Date.now() + 60_000).toISOString() } });
  render(within(<Rest exercise={{ id: "loops", status: "pending" } as Exercise}>The exercise</Rest>));
  await screen.findByRole("timer");
  expect(scene()).toBe("bird doze");
  // Night falls on the bird with no more ado: it would vanish.
  dark = true;
  act(() => change());
  expect(scene()).toBe("bird doze");
  await act(() => vi.advanceTimersByTimeAsync(61_000));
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

const proposal = (id: string, units: number, change = "added") =>
  ({
    id,
    diff: { changes: [{ kind: "course", change, course: "go/1" }], large: [] },
    curriculum: { courses: [{ track: "go", level: 1, units: Array(units).fill({}) }] },
  }) as unknown as CurriculumProposal;

test("a new course comes with a stone for each unit, once, and no other proposal does", () => {
  forgetKept();
  const at = (which: CurriculumProposal | null, busy = false) => <CourseCame proposal={which} busy={busy} />;
  const first = render(at(null));
  first.rerender(at(proposal("one", 5), true));
  expect(scene()).toBeUndefined();
  first.rerender(at(proposal("one", 5)));
  expect(scene()).toBe("stones 5");
  // The designer says more, and the same one waits.
  end();
  first.rerender(at(proposal("one", 5), true));
  first.rerender(at(proposal("one", 5)));
  expect(scene()).toBe("stones 5 seen");
  first.rerender(at(proposal("two", 4, "changed")));
  expect(scene()).toBeUndefined();
  first.rerender(at({ ...proposal("three", 0), adaptation: {} } as CurriculumProposal));
  expect(scene()).toBe("book");
  first.unmount();
  render(at(proposal("one", 5)));
  expect(scene()).toBeUndefined();
});

test("it comes out of the reeds only as the profile is turned on", () => {
  const { rerender } = render(<CameOut on={undefined}>{null}</CameOut>);
  rerender(<CameOut on>{null}</CameOut>);
  expect(scene()).toBeUndefined();
  rerender(<CameOut on={false}>{null}</CameOut>);
  expect(scene()).toBeUndefined();
  rerender(<CameOut on>{null}</CameOut>);
  expect(scene()).toBe("reeds");
  end();
  expect(scene()).toBeUndefined();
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
  expect(scene()).toBe("writes write");
  await news(3, "manual_failed", 1);
  expect(scene()).toBeUndefined();
});

test("it says goodbye only to who just deleted their data", () => {
  serve();
  const first = render(within(<Join />));
  expect(scene()).toBeUndefined();
  first.unmount();
  farewell.due = true;
  const second = render(within(<Join />));
  expect(scene()).toBe("bye");
  end();
  expect(scene()).toBe("bye");
  second.unmount();
  render(within(<Join />));
  expect(scene()).toBeUndefined();
});

test("its name is asked in the break only until it has one or is told «not now», and never of a server without names", async () => {
  forgetKept();
  const question = () => screen.queryByRole("textbox", { name: "What is the capybara's name?" });
  const open = async (status: object) => {
    cleanup();
    queryClient.clear();
    serve({ "/api/status": status });
    render(within(<NameIt onDone={() => {}} />));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  };
  await open({});
  expect(question()).toBeNull();
  await open({ capybaraName: "Bruno" });
  expect(question()).toBeNull();
  await open({ capybaraName: null });
  expect(question()).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  await open({ capybaraName: null });
  expect(question()).toBeNull();
});
