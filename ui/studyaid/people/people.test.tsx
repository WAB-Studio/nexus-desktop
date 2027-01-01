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
import { queryClient } from "../data/query";
import i18n from "../i18n";
import CommunityPage from "./CommunityPage";
import MePage from "./MePage";
import PersonPage from "./PersonPage";
import { transitMap } from "./transitMap";

beforeAll(() => {
  standInForLayers();
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

const say = (key: string) => i18n.t(key, { ns: "community" });
const svg = (inside: string): Art => ({ kind: "svg", svg: `<svg viewBox="0 0 24 24">${inside}</svg>` });
const person = (avatar: Art): PublicProfile => ({ handle: "eve", name: "Eve Mallory", line: "", avatar, banner: null, mastery: null, paths: [] });
const mine = (on: boolean): MyCommunity => ({
  profile: { on, handle: "ana", name: "Ana Ruiz", line: "", avatar: null, banner: null, mastery: null, company: false },
  mastered: [],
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
            <Route path="/me" element={<MePage />} />
            <Route path="/people" element={<CommunityPage />} />
            <Route path="/people/:handle" element={<PersonPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

test("a profile that is off says that only its owner sees it", async () => {
  open("/me", { "/api/community/me": mine(false) });
  expect(await screen.findByText(say("off"))).toBeTruthy();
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

const card = { name: "SQL", goal: "", courses: ["Queries"], topics: 0, logo: null };

test("publishing takes one press, which can be undone, and says when nobody sees it", async () => {
  const before: MyCommunity = { ...mine(false), tracks: [{ track: "sql", card, published: null }] };
  const after: MyCommunity = { ...before, tracks: [{ track: "sql", card, published: { ...card, id: "p1", updatedAt: "" } }] };
  const path = "/api/community/me/paths/sql";
  open("/me", { "/api/community/me": before, [`PUT ${path}`]: after, [`DELETE ${path}`]: before });
  fireEvent.click(await screen.findByRole("button", { name: say("paths.publish") }));
  await screen.findByText(say("paths.hidden"));
  fireEvent.click(screen.getByRole("button", { name: say("paths.undo") }));
  await screen.findByRole("button", { name: say("paths.publish") });
  expect(sent).toEqual([["PUT", path, {}], ["DELETE", path, undefined]]);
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
  const eve = { handle: "eve", name: "Eve Mallory", line: "", avatar: null, paths: paths("hers") };
  const ana = { handle: "ana", name: "Ana Ruiz", line: "", avatar: null, paths: paths("mine") };
  open("/people", { "/api/community/me": mine(true), "/api/community/people": [ana, eve], "/api/curriculum/agent": { adapting: "Physics" } });
  await screen.findByRole("button", { name: i18n.t("path.adapt", { ns: "paths" }) });
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("path.adapt", { ns: "paths" }) }));
  await screen.findByText(/Physics/);
  fireEvent.click(screen.getByRole("button", { name: i18n.t("path.adaptConfirm", { ns: "paths" }) }));
  await waitFor(() => expect(sent).toEqual([["POST", "/api/community/paths/hers/adapt", {}]]));
});

test("the postcard says only what is ticked", async () => {
  let drawn: string[] = [];
  const pen = { clearRect: () => (drawn = []), fillText: (text: string) => drawn.push(text), measureText: () => ({ width: 1 }) };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(pen as never);
  Object.defineProperty(document, "fonts", { value: { ready: Promise.resolve() }, configurable: true });
  const topics = (...ids: string[]) => ids.map((id) => ({ id, name: id, requires: [], related: [] }));
  const course = (track: string, ...ids: string[]) => ({ track, level: 1, name: track, units: [{ id: track, name: track, topics: topics(...ids) }], outline: [], after: [], alongside: [] });
  const done = (phase: string) => ({ done: true, placed: phase === "placed", phase, worked: [] });
  open("/me", {
    "/api/community/me": { ...mine(false), tracks: ["sql", "paused"].map((track) => ({ track, card: { ...card, name: track }, published: null })) },
    "/api/curriculum": { tracks: [{ id: "sql", active: true }, { id: "paused", active: false }], courses: [course("sql", "a", "b"), course("go", "c")] },
    "/api/curriculum/progress": { tracks: {}, courses: {}, topics: { a: done("mastered"), b: done("review"), c: done("placed") } },
  });
  const text = (key: string, count?: number) => i18n.t(`studyaid.view.postcard.${key}`, { count });
  fireEvent.click(await screen.findByRole("button", { name: text("title") }));
  await waitFor(() => expect(drawn).toEqual(["Ana Ruiz", text("studies"), "sql", "2", text("mastered", 2), "1", text("finished", 1)]));
  fireEvent.click(screen.getByLabelText("@ana"));
  fireEvent.click(screen.getByLabelText(text("studies")));
  fireEvent.click(screen.getByLabelText(`1 ${text("finished", 1)}`));
  await waitFor(() => expect(drawn).toEqual(["@ana", "2", text("mastered", 2)]));
});
