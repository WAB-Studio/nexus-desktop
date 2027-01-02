// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Navigate } from "react-router";
import type { CardsDue } from "studyaid-client/api";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { fakeWeb, TORRE } from "../../testing/fakePlatform";
import CardsPage from "../cards/CardsPage";
import ExercisePage from "../exercise/ExercisePage";
import i18n from "../i18n";
import { platform } from "../platform";
import RoadmapPage from "../roadmap/RoadmapPage";
import { studyRouter } from "../routes";
import { StudyAid } from "../StudyAid";
import { api } from "./client";
import { whyOff } from "./connection";
import { queryClient } from "./query";

beforeAll(() => void i18n.changeLanguage("en"));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  queryClient.clear();
  sessionStorage.clear();
});

const DUE = { cards: [{ id: "bank", front: "bank", back: "a place", track: "en", source: "lookup", mode: "recall", isNew: false }], due: 1, minutes: 1 } as unknown as CardsDue;
const answer = (path: string) => (path === "/api/cards/due" ? DUE : path === "/api/community/me" ? null : []);
const openCards = () => render(<StudyAid router={studyRouter([{ path: "/", name: "review", View: CardsPage }], "test")} />);
const pressable = (name: string) => !screen.getByRole("button", { name }).matches(":disabled");

test("with its computer gone a card stays on screen and nothing in it can be pressed, until it is back; why is said", async () => {
  const web = fakeWeb(answer);
  openCards();
  await screen.findByRole("button", { name: "Show answer" });
  await waitFor(() => expect(pressable("Show answer")).toBe(true));
  expect(screen.getByRole("img", { name: /Torre/ })).toBeTruthy();

  await web.now({ ...TORRE, awaySince: "2027-01-01T22:40:00Z" });
  await waitFor(() => expect(pressable("Show answer")).toBe(false));
  expect(screen.getByRole("heading", { name: "bank" })).toBeTruthy();
  await expect(api.reviewCard("bank", { key: crypto.randomUUID(), rating: 3, seconds: 1 })).rejects.toMatchObject({ code: "held" });
  // What asks nothing of it goes on.
  await api.setLanguage("en");
  expect(web.sent).toContain("PUT /api/settings/language");
  expect(web.sent).not.toContain("POST /api/cards/bank/review");

  // Put away, the line leaves its warning in the header, which brings it back; and it is said again the next time.
  const said = () => screen.queryByText(/Torre is off/);
  const sign = () => screen.getByRole("button", { name: /Torre/ });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(said()).toBeNull();
  fireEvent.click(sign());
  expect(said()).toBeTruthy();
  fireEvent.click(sign());
  await web.now(TORRE);
  await waitFor(() => expect(pressable("Show answer")).toBe(true));
  await web.now({ ...TORRE, awaySince: "2027-01-01T23:00:00Z" });
  await waitFor(() => expect(said()).toBeTruthy());
});

/** An open exercise of one question, on the address the router starts at. */
function openExercise(given: object = {}) {
  const work = { parts: [{ id: "a", ask: "Which one?", input: "choice", options: ["This", "That"], steps: [], final: "" }] };
  const detail = {
    exercise: { id: "loops", title: "Loops", track: "en", kind: "problems", topics: [], depth: 1, scaffolding: "high", language: null, status: "in_progress" },
    view: ["work", "solution"],
    screen: { work: "work.json", canvasPieces: null, calculator: [], conversation: false, tips: [] },
    submission: { state: "none", parts: [] },
    events: [],
    reports: [],
    chatOpen: true,
    activeSeconds: 0,
    learn: { order: "problem", phase: "solve", explanation: "shown", attempted: true, lesson: null },
    ...given,
  };
  const served: Record<string, unknown> = {
    "/api/exercises/loops": detail,
    "/api/curriculum": { tracks: [], courses: [] },
    "/api/curriculum/progress": { courses: {} },
  };
  const web = fakeWeb((path) => served[path] ?? answer(path));
  Object.assign(platform.saving, {
    open: async ({ path }: { path: string }) => ({ content: path === "work.json" ? JSON.stringify(work) : "# Loops", version: "v" }),
    onTime: async () => () => {},
    active: async () => {},
    away: async () => {},
  });
  render(<StudyAid router={studyRouter([{ path: "/", name: "home", View: () => <Navigate to="/exercises/loops" /> }, { path: "/exercises/:id", name: "exercise", ownHeader: true, View: ExercisePage }], "test")} />);
  return web;
}

test("an open exercise with no computer is only to read, and offers no solution as a closed one does", async () => {
  const web = openExercise();
  const option = () => screen.getByRole<HTMLInputElement>("radio", { name: "This" });
  await waitFor(() => expect(option().disabled).toBe(false));
  expect(pressable("Submit")).toBe(true);
  await web.now({ ...TORRE, awaySince: "2027-01-01T22:40:00Z" });
  await waitFor(() => expect(option().disabled).toBe(true));
  expect(pressable("Submit")).toBe(false);
  for (const menu of screen.getAllByRole("button", { name: "More actions" })) expect(menu.matches(":disabled")).toBe(true);
  expect(screen.queryByRole("button", { name: /solution/i })).toBeNull();
});

test("what needs a desk opens with a mouse or none, on any client and however narrow, and under a finger it only says so", async () => {
  const pointer = (finger: boolean) =>
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("width") || (query.includes("coarse") && finger), addEventListener() {}, removeEventListener() {} }));
  pointer(true);
  openExercise({ desk: true });
  await screen.findByRole("heading", { name: "Only on a computer" });
  cleanup();
  queryClient.clear();
  sessionStorage.clear();
  pointer(false);
  openExercise({ desk: true });
  await screen.findByRole("radio", { name: "This" });
});

test("with no computer the roadmap is all there to look at, and its designer takes nothing", async () => {
  const served: Record<string, unknown> = {
    "/api/curriculum": { tracks: [], courses: [] },
    "/api/curriculum/progress": { courses: {} },
    "/api/curriculum/agent": { transcript: [], proposal: null, profileProposal: null, autoApply: false, busy: false },
  };
  const web = fakeWeb((path) => (path in served ? served[path] : path === "/api/focus/budget" ? null : answer(path)));
  render(<StudyAid router={studyRouter([{ path: "/", name: "home", View: () => <Navigate to="/roadmap?designer=open" /> }, { path: "/roadmap", name: "roadmap", View: RoadmapPage }], "test")} />);
  const box = () => screen.getByRole("textbox");
  await waitFor(() => expect(box().matches(":disabled")).toBe(false));
  await web.now({ ...TORRE, awaySince: "2027-01-01T22:40:00Z" });
  await waitFor(() => expect(box().matches(":disabled")).toBe(true));
  expect(pressable("Review my weak spots")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Close the course designer" }));
  await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
});

test("only who never had a computer gets the whole screen for it", async () => {
  const web = fakeWeb(answer);
  web.computer = null;
  openCards();
  await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  expect(screen.queryByRole("button", { name: "Show answer" })).toBeNull();
});

test("what stops it: first that there is no computer there, then its Claude, and the plan's limit until its hour", () => {
  const now = Date.parse("2027-01-02T10:00:00Z");
  const limitUntil = "2027-01-02T12:00:00Z";
  expect(whyOff({ computer: null, limitUntil }, now)).toEqual({ why: "none" });
  expect(whyOff({ computer: { ...TORRE, awaySince: "2027-01-02T09:00:00Z", claude: "not_logged_in" }, limitUntil }, now)).toMatchObject({ why: "away" });
  expect(whyOff({ computer: { ...TORRE, claude: "not_logged_in" }, limitUntil }, now)).toMatchObject({ why: "claude", claude: "not_logged_in" });
  expect(whyOff({ computer: TORRE, limitUntil }, now)).toMatchObject({ why: "limit" });
  expect(whyOff({ computer: TORRE, limitUntil }, Date.parse(limitUntil))).toBeNull();
});
