// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { CurriculumProposal } from "studyaid-client/api";
import type { AdaptedTopic, PathDraft } from "studyaid-client/community";
import { standInForLayers } from "../../common/browserLayers";
import { queryClient } from "../data/query";
import { CourseProposalCard } from "../designer/CourseProposal";
import i18n from "../i18n";
import { PublishPath } from "./PublishPath";

const DRAFT: PathDraft = {
  ...{ name: "SQL", goal: "", courses: ["Queries"], topics: 1, logo: null, languages: [], targetLanguage: null },
  ...{ kinds: [{ kind: "coding", weight: 1 }], approach: "Short sessions at night", approachShown: false },
  built: [
    {
      ...{ level: 1, name: "Queries", source: "", outline: [] },
      units: [{ id: "u", name: "Joins", topics: [{ id: "t", name: "Inner join", description: "", key_points: [], depth: 1, requires: [], source_ref: "" }] }],
    },
  ],
};

let sent: unknown[];
let draft: PathDraft;
beforeAll(standInForLayers);
beforeEach(async () => {
  sent = [];
  draft = DRAFT;
  sessionStorage.clear();
  await i18n.changeLanguage("en");
  mockIPC((cmd, args) => {
    if (cmd !== "studyaid_request") return null;
    const { method, path, body } = (args as { request: { method: string; path: string; body: unknown } }).request;
    if (method === "PUT") sent.push(body);
    if (path.endsWith("/me/paths/sql") && method === "GET") return draft;
    if (path.startsWith("/api/community/me")) return { profile: { on: true }, tracks: [], blocked: [] };
    if (path.startsWith("/api/community/people/")) throw { code: "refused", detail: { status: 404, message: "Gone" } };
    return { tracks: [], courses: [] };
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
});

const show = (children: ReactNode) =>
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );

test.each([
  { shown: false, click: false },
  { shown: false, click: true },
  { shown: true, click: false },
])("publishing sends how the track is worked only when it is checked, as it was the last time ($shown, $click)", async ({ shown, click }) => {
  draft = { ...DRAFT, approachShown: shown };
  const onClose = vi.fn();
  show(<PublishPath track="sql" onClose={onClose} />);
  // Nothing goes without a goal for others.
  const publish = await screen.findByRole<HTMLButtonElement>("button", { name: "Publish" });
  expect(publish.disabled).toBe(true);
  fireEvent.change(screen.getByRole("textbox", { name: "Public goal" }), { target: { value: "Pass interviews" } });
  // It is read whole before it is included.
  screen.getByText(DRAFT.approach);
  if (click) fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(publish);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(sent).toEqual([{ goal: "Pass interviews", approach: shown || click }]);
});

test("an adapted path shows each topic with what was done and why, and waits for Apply with auto-apply on", async () => {
  const topics: AdaptedTopic[] = [
    { id: "a", name: "Joins", course: "Queries", change: "kept" },
    { id: "b", name: "Transactions", course: "Queries", change: "dropped", reason: "You never write to the database" },
  ];
  const proposal: CurriculumProposal = {
    ...{ id: "p", createdAt: "", summary: "Your version of SQL", curriculum: { tracks: [], courses: [] }, diff: { changes: [], large: [] } },
    ...{ reasons: {}, stale: false, manual: true },
    adaptation: { path: { id: "x", name: "SQL", author: { handle: "ana", name: "Ana", line: "", avatar: null } }, topics, courses: [{ level: 2, name: "Tuning", change: "outlined" }] },
  };
  show(<CourseProposalCard proposal={proposal} autoApply answer={{ disabled: false, onApply() {}, onDismiss() {} }} />);
  const dropped = (await screen.findByText("Transactions")).closest("li")!;
  within(dropped).getByText("Dropped");
  within(dropped).getByText("You never write to the database");
  within(screen.getByText("Tuning").closest("li")!).getByText("Sketch");
  screen.getByText(/waits for you to apply it, even with automatic acceptance on/);
});
