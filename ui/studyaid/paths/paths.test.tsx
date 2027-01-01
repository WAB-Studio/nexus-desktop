// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, test } from "vitest";
import type { CurriculumProposal } from "studyaid-client/api";
import type { AdaptedTopic } from "studyaid-client/community";
import { standInForLayers } from "../../common/browserLayers";
import { queryClient } from "../data/query";
import { CourseProposalCard } from "../designer/CourseProposal";
import i18n from "../i18n";

beforeAll(standInForLayers);
beforeEach(async () => {
  sessionStorage.clear();
  await i18n.changeLanguage("en");
  mockIPC((cmd, args) => {
    if (cmd !== "studyaid_request") return null;
    const { path } = (args as { request: { path: string } }).request;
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
