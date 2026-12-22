// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import axe from "axe-core";
import { StrictMode } from "react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { Course, Curriculum, CurriculumAgentState, Topic, Track } from "studyaid-client/api";
import { standInForLayers } from "../../common/browserLayers";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import { router } from "../routes";
import StudyAidView from "../StudyAidView";

const track = (id: string): Track => ({
  ...{ id, name: `Track ${id}`, goal: "", active: true, weekly: 2, kinds: [], languages: [], approach: "" },
  ...{ targetLanguage: null, spokenGoal: null, deadline: null },
});
const topic = (id: string, requires: string[] = []): Topic => ({
  ...{ id, name: `Topic ${id}`, description: "", key_points: ["One idea"], depth: 1, requires },
  ...{ related: [], source_ref: "", retired: false },
});
const course = (id: string, archived = false): Course => ({
  ...{ track: id, level: 1, name: `Course ${id}`, source: "", why: "", intro: "", outline: [], after: [], alongside: [], archived },
  units: [{ id: `${id}-u`, name: `Unit ${id}`, goal: "", topics: [topic(`${id}-1`), topic(`${id}-2`, [`${id}-1`])] }],
});
const SYLLABUS: Curriculum = { tracks: ["a", "b", "old"].map(track), courses: [course("a"), course("b"), course("old", true)] };
const IDLE = { transcript: [], proposal: null, profileProposal: null, habitProposal: null, busy: false, activity: [], interrupted: false, autoApply: false, weaknessReview: false };

let designer: CurriculumAgentState;
let sent: string[];
beforeAll(async () => {
  // The route's own import can take longer than a query waits, with the whole suite running.
  await import("./RoadmapPage");
  standInForLayers();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
beforeEach(async () => {
  designer = IDLE;
  sent = [];
  await i18n.changeLanguage("en");
  mockIPC(
    (cmd, args) => {
      if (cmd === "studyaid_link") return { state: "up" };
      if (cmd === "studyaid_flows") return [];
      if (cmd !== "studyaid_request") return null;
      const { method, path } = (args as { request: { method: string; path: string } }).request;
      if (method === "POST" && path !== "/api/log") sent.push(path);
      if (path === "/api/status") return { language: "en" };
      if (path === "/api/curriculum") return SYLLABUS;
      if (path === "/api/curriculum/progress") return { tracks: {}, courses: {}, topics: {} };
      if (path === "/api/curriculum/agent") return designer;
      return path === "/api/focus/budget" ? null : [];
    },
    { shouldMockEvents: true },
  );
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

const open = async (address: string) => {
  await act(() => router.navigate(address));
  render(
    <StrictMode>
      <StudyAidView shown />
    </StrictMode>,
  );
  await screen.findByRole("tablist", { name: "Views" });
};
const panel = () => screen.queryByRole("complementary", { name: "Curriculum agent" });

test("what a link asks of the designer is taken once and leaves the address", async () => {
  await open("/roadmap?view=curriculum&designer=open&ask=Hello%20there");
  await waitFor(() => expect(within(panel()!).getByRole<HTMLTextAreaElement>("textbox").value).toBe("Hello there"));
  expect(router.state.location.search).toBe("?view=curriculum&designer=open");

  await act(() => router.navigate("/roadmap?review=habits"));
  await waitFor(() => expect(router.state.location.search).toBe("?designer=open"));
  await waitFor(() => expect(sent).toEqual(["/api/curriculum/agent/habit-review"]));
});

test("a proposal opens the designer, but not the one it was closed on", async () => {
  const propose = (id: string) => {
    designer = { ...IDLE, profileProposal: { id, content: "", reason: "", stale: false } as unknown as CurriculumAgentState["profileProposal"] };
    return act(() => queryClient.invalidateQueries());
  };
  await open("/roadmap");
  expect(panel()).toBeNull();
  await propose("one");
  await waitFor(() => expect(panel()).toBeTruthy());

  fireEvent.click(screen.getByRole("button", { name: "Ask for changes to the curriculum" }));
  await waitFor(() => expect(panel()).toBeNull());
  await propose("one");
  expect(panel()).toBeNull();
  await propose("two");
  await waitFor(() => expect(panel()).toBeTruthy());
});

test("the map, a course and the syllabus pass axe, and an archived program is only in the syllabus (RNF-16)", async () => {
  const violations = async () => {
    const found = await axe.run(document.querySelector<HTMLElement>(".roadmap")!, { rules: { "color-contrast": { enabled: false } } });
    return found.violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(" ")).join(", ")}`);
  };
  await open("/roadmap");
  const programs = await screen.findByRole("tablist", { name: "Programs" });
  expect(within(programs).getAllByRole("tab")).toHaveLength(2);
  expect(await violations()).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "About: Course a" }));
  expect(within(await screen.findByRole("dialog", { name: "Course a" })).getByText("Unit a")).toBeTruthy();
  expect(await violations()).toEqual([]);

  fireEvent.click(screen.getByRole("tab", { name: "Curriculum" }));
  await screen.findByRole("region", { name: "Tracks" });
  expect(screen.getByRole("button", { name: "Unarchive: Track old" })).toBeTruthy();
  expect(await violations()).toEqual([]);
});
