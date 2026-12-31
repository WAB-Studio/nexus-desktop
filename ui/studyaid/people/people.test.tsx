// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter, Route, Routes } from "react-router";
import type { Art, MyCommunity, PublicProfile } from "studyaid-client/community";
import { afterEach, expect, test } from "vitest";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import MePage from "./MePage";
import PersonPage from "./PersonPage";
import { transitMap } from "./transitMap";

afterEach(() => {
  cleanup();
  queryClient.clear();
});

const say = (key: string) => i18n.t(key, { ns: "community" });
const svg = (inside: string): Art => ({ kind: "svg", svg: `<svg viewBox="0 0 24 24">${inside}</svg>` });
const person = (avatar: Art): PublicProfile => ({ handle: "eve", name: "Eve Mallory", line: "", avatar, banner: null, paths: [] });
const mine = (on: boolean): MyCommunity => ({
  profile: { on, handle: "ana", name: "Ana Ruiz", line: "", avatar: null, banner: null },
  suggested: { handle: "ana", name: "Ana Ruiz" },
  tracks: [],
  blocked: [],
});

function open(path: string, answers: Record<string, unknown>) {
  mockIPC((cmd, args) => (cmd === "studyaid_request" ? answers[(args as { request: { path: string } }).request.path] : undefined), { shouldMockEvents: true });
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/me" element={<MePage />} />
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
