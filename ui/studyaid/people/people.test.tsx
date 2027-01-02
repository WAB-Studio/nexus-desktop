// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router";
import type { Art, MyCommunity, PublicProfile } from "studyaid-client/community";
import { Toaster } from "sonner";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { standInForLayers } from "../../common/browserLayers";
import { forgetKept } from "../../common/kept";
import { queryClient } from "../data/query";
import { Header } from "../Header";
import i18n from "../i18n";
import CommunityPage from "./CommunityPage";
import MePage from "./MePage";
import PersonPage from "./PersonPage";
import { transitMap } from "./transitMap";

vi.mock("../capybara/useLogoState", () => ({ useLogoState: () => "still" }));

beforeAll(async () => {
  standInForLayers();
  await i18n.changeLanguage("en");
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

const say = (key: string) => i18n.t(key, { ns: "community" });
const view = (key: string) => i18n.t(`studyaid.view.community.${key}`);
const svg = (inside: string): Art => ({ kind: "svg", svg: `<svg viewBox="0 0 24 24">${inside}</svg>` });
const person = (avatar: Art): PublicProfile => ({ handle: "eve", name: "Eve Mallory", line: "", avatar, banner: null, week: null, mastery: [], lines: [], paths: [] });
const mine = (isIn: boolean): MyCommunity => ({
  in: isIn,
  profile: { handle: "ana", name: "Ana Ruiz", line: "", avatar: null, banner: null },
  mastered: [],
  lines: [],
  week: null,
  weekShown: true,
  suggested: { handle: "ana", name: "Ana Ruiz" },
  drawn: { avatar: null, banner: null },
  tracks: [],
  blocked: [],
});

interface Request {
  method: string;
  path: string;
  body?: unknown;
}
const sent: unknown[] = [];
/** What the last flow started says. */
let flow: (message: unknown) => void;

/** `answers`: by path, or by method and path for what changes something. */
function open(path: string, answers: Record<string, unknown>) {
  sent.length = 0;
  mockIPC(
    (cmd, args) => {
      if (cmd === "studyaid_run_flow") {
        sent.push((args as { args: unknown }).args);
        flow = (args as { onEvent: { onmessage: typeof flow } }).onEvent.onmessage;
      }
      if (cmd !== "studyaid_request") return undefined;
      const { method, path, body } = (args as { request: Request }).request;
      if (method === "GET") return answers[path];
      sent.push([method, path, body]);
      return answers[`${method} ${path}`];
    },
    { shouldMockEvents: true },
  );
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <Toaster />
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/" element={<Header />} />
            <Route path="/me" element={<MePage />} />
            <Route path="/people" element={<CommunityPage />} />
            <Route path="/people/:handle" element={<PersonPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

test("the profile of who is out says that only they see it", async () => {
  open("/me", { "/api/community/me": mine(false) });
  expect(await screen.findByText(view("alone"))).toBeTruthy();
  expect(screen.queryByText(say("asOthers"))).toBeNull();
});

test("another student's drawing is an image, and one that fails the check is not drawn: their initials are", async () => {
  const profileWith = async (avatar: Art) => {
    const { container } = open("/people/eve", { "/api/community/me": mine(true), "/api/community/people/eve": person(avatar) });
    await screen.findByRole("heading", { name: "Eve Mallory" });
    return container.querySelector(".cover-avatar")!;
  };
  expect((await profileWith(svg('<path d="M0 0h24v24z"/>'))).querySelector("img")?.src).toMatch(/^data:image\/svg/);
  for (const bad of [svg("<script>alert(1)</script>"), svg('<image href="https://a.b/c.png"/>'), { kind: "image", src: "https://a.b/c.png" } as Art]) {
    cleanup();
    queryClient.clear();
    const avatar = await profileWith(bad);
    expect(avatar.textContent).toBe("EM");
    expect(avatar.querySelector("img, script, image")).toBeNull();
  }
});

test("the same paths draw the same banner, in any order", () => {
  expect(transitMap(["Backend", "Russian", "Physics"])).toEqual(transitMap(["Physics", "Backend", "Russian"]));
});

const card = { name: "SQL", courses: ["Queries"], topics: 0, logo: null };

test("entering is one press, and leaving another that can be undone", async () => {
  const path = "/api/community/me/in";
  open("/me", { "/api/community/me": mine(false), [`PUT ${path}`]: mine(true), [`DELETE ${path}`]: mine(false) });
  fireEvent.click(await screen.findByRole("button", { name: view("enter.button") }));
  await screen.findByText(say("asOthers"));
  fireEvent.click(screen.getAllByRole("button", { name: say("people.actions") })[0]);
  fireEvent.click(screen.getByRole("menuitem", { name: view("leave") }));
  await screen.findByText(view("alone"));
  fireEvent.click(await screen.findByRole("button", { name: view("undo") }));
  await screen.findByText(say("asOthers"));
  expect(sent).toEqual([["PUT", path, { told: true }], ["DELETE", path, undefined], ["PUT", path, { told: false }]]);
});

test("whoever was in is asked once whether their week shows, and each week in the list is its ring", async () => {
  const ring = (done: number) => ({ met: done === 3, tracks: [{ done, target: 3 }] });
  const someone = (handle: string, week: object | null) => ({ handle, name: handle, line: "", avatar: null, paths: [], week });
  const change = "/api/community/me/week";
  open("/people", {
    "/api/community/me": { ...mine(true), weekShown: null },
    "/api/community/people": [someone("bea", ring(3)), someone("eve", ring(1)), someone("zoe", null)],
    "/api/community/news": { people: [], lines: [] },
    "/api/community/studying": [{ handle: "eve", name: "eve", avatar: null }],
    [`PUT ${change}`]: { ...mine(true), weekShown: false },
  });
  const row = async (handle: string) => (await screen.findByText(`@${handle}`)).closest("li")!;
  await waitFor(async () => expect((await row("eve")).textContent).toContain(view("studying")));
  const rings = await Promise.all(["bea", "eve", "zoe"].map(async (handle) => (await row(handle)).querySelector(".week-ring")?.textContent));
  expect(rings.map((text) => text?.slice(0, 3))).toEqual(["3/3", "1/3", undefined]);
  expect((await screen.findByRole("img", { name: view("week.met") })).closest("li")).toBe(await row("bea"));
  fireEvent.click(screen.getByRole("button", { name: view("hide") }));
  await waitFor(() => expect(screen.queryByText(view("week.ask"))).toBeNull());
  expect(sent).toEqual([["PUT", change, { shown: false }]]);
});

test("everybody's lines say who and what, and those of others are news only until this PC shows them", async () => {
  const line = (handle: string, names: string[]) => ({ ids: names, handle, kind: "topics" as const, names, track: "SQL", path: null, day: "2026-12-20" });
  const news = { people: [{ handle: "eve", name: "Eve Mallory", avatar: null }, { handle: "ana", name: "Ana Ruiz", avatar: null }], lines: [line("ana", ["Views"])] };
  const answers = { "/api/community/me": mine(true), "/api/community/news": news, "/api/community/people": [] };
  const dot = () => screen.queryByRole("img", { name: view("unseen") });
  const header = async () => {
    cleanup();
    queryClient.clear();
    open("/", answers);
    await waitFor(() => expect(queryClient.getQueryData(["community", "news"])).toBeTruthy());
  };
  forgetKept();
  await header();
  expect(dot()).toBeNull();
  news.lines.unshift(line("eve", ["Joins", "Indexes"]));
  await header();
  expect(dot()).toBeTruthy();
  cleanup();
  open("/people", answers);
  const row = (await screen.findByText("2 topics")).closest("li")!;
  expect(row.textContent).toContain("Eve Mallory mastered 2 topics");
  expect(row.textContent).toContain("Joins and Indexes");
  await header();
  expect(dot()).toBeNull();
  // A topic more in the same line is news; what left and came back is not.
  news.lines[0] = line("eve", ["Joins", "Indexes", "Plans"]);
  await header();
  expect(dot()).toBeTruthy();
});

test("names and topics written like tags, or like a translation's values, are said as they are", async () => {
  const names = ["Lists: <ul></ul>, <li></li> and {{count}}"];
  const line = { ids: ["a"], handle: "eve", kind: "topics", names, track: "HTML", path: null, day: "2026-12-20" };
  const news = { people: [{ handle: "eve", name: "<a></a>", avatar: null }], lines: [line] };
  open("/people", { "/api/community/me": mine(true), "/api/community/news": news, "/api/community/people": [] });
  expect((await screen.findByText(names[0])).closest("p")!.textContent).toBe(`<a></a> mastered ${names[0]}`);
});

test("a drawing they have is changed or drawn anew, and the dialog does not wait for it", async () => {
  const has = mine(true);
  has.profile!.avatar = svg('<path d="M0 0h24v24z"/>');
  open("/me?art=avatar", { "/api/community/me": has });
  fireEvent.change(await screen.findByLabelText(say("art.changeRequest")), { target: { value: "A hat" } });
  fireEvent.click(screen.getByRole("button", { name: say("art.change") }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sent).toEqual([{ slot: "avatar", request: "A hat", change: true }]);
  // A failure is the server's news to tell; a cut, which it cannot, is said here.
  flow({ kind: "failed", code: "refused", detail: { status: 503, message: "Too complex" } });
  flow({ kind: "failed", code: "refused", detail: { status: 410, message: "It was cut" } });
  await screen.findByText("It was cut");
  expect(screen.queryByText("Too complex")).toBeNull();
});

test("the community shows everybody's paths, and copies any but one's own once it is said what that does", async () => {
  const paths = (id: string) => [{ ...card, id, updatedAt: "2026-12-31" }];
  const eve = { handle: "eve", name: "Eve Mallory", line: "", avatar: null, week: null, paths: paths("hers") };
  const ana = { handle: "ana", name: "Ana Ruiz", line: "", avatar: null, week: null, paths: paths("mine") };
  open("/people", { "/api/community/me": mine(true), "/api/community/people": [ana, eve], "/api/community/news": { people: [], lines: [] }, "/api/curriculum/agent": { adapting: "Physics" } });
  await screen.findByRole("button", { name: i18n.t("path.adapt", { ns: "paths" }) });
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("path.adapt", { ns: "paths" }) }));
  await screen.findByText(/Physics/);
  fireEvent.click(screen.getByRole("button", { name: i18n.t("path.adaptConfirm", { ns: "paths" }) }));
  await waitFor(() => expect(sent).toEqual([["POST", "/api/community/paths/hers/adapt", {}]]));
});
