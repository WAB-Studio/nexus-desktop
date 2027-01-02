// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CardsDue } from "studyaid-client/api";
import { afterEach, beforeAll, expect, test } from "vitest";
import { fakeWeb, TORRE } from "../../testing/fakePlatform";
import CardsPage from "../cards/CardsPage";
import i18n from "../i18n";
import { studyRouter } from "../routes";
import { StudyAid } from "../StudyAid";
import { api } from "./client";
import { whyOff } from "./connection";
import { queryClient } from "./query";

beforeAll(() => void i18n.changeLanguage("en"));
afterEach(() => {
  cleanup();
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
