// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import type { GenerationJob, GenerationSnapshot } from "studyaid-client/api";
import { expect, test } from "vitest";
import { LiveProvider } from "../data/live";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import { GenerationCard } from "./GenerationCard";

const job = (change: Partial<GenerationJob>): GenerationJob => ({
  id: "1",
  requestedTrack: "ux",
  track: "ux",
  status: "running",
  queuedAt: "2026-12-21T10:00:00Z",
  startedAt: "2026-12-21T10:00:00Z",
  finishedAt: null,
  attempt: 1,
  maxAttempts: 3,
  exerciseId: null,
  title: null,
  error: null,
  steps: [],
  ...change,
});

test("a job is being written only while this Nexus writes it, and one that failed is asked again or dismissed", async () => {
  await i18n.changeLanguage("en");
  let queue: GenerationSnapshot = { running: [job({})], queued: [], recent: [], max: 8 };
  let refused = true;
  mockIPC(
    (cmd, args) => {
      if (cmd === "studyaid_flows") return [];
      if (cmd === "studyaid_link") return { state: "up" };
      if (cmd !== "studyaid_request") return;
      const { path } = (args as { request: { path: string } }).request;
      if (path === "/api/generation") return queue;
      if (path === "/api/generate" && refused) throw { code: "refused", detail: { status: 429, message: "The queue is full" } };
      return path === "/api/curriculum" ? { tracks: [{ id: "ux", name: "Design" }], courses: [] } : [];
    },
    { shouldMockEvents: true },
  );
  const said = (next: GenerationSnapshot) =>
    act(() => emit("studyaid-news", { event: "generation_updated", data: { id: 1, type: "generation_updated", ts: "", generation: (queue = next) } }));
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <LiveProvider>
          <GenerationCard>nothing on its way</GenerationCard>
        </LiveProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  );
  await screen.findByRole("region", { name: "Design" });
  expect(screen.queryByRole("timer")).toBeNull();
  expect(screen.queryByText("Writing")).toBeNull();

  const flow = { id: "f", flow: "agent-work", args: { id: "w", kind: "generation", waited: false }, background: true, startedMs: 0 };
  await act(() => emit("studyaid-flows-changed", [flow]));
  expect(screen.getByRole("timer")).toBeTruthy();
  expect(screen.getByText("Writing")).toBeTruthy();

  // Its Nexus closed: the server queues it again.
  await act(() => emit("studyaid-flows-changed", []));
  await said({ running: [], queued: [job({ status: "queued", startedAt: null })], recent: [], max: 8 });
  await screen.findByText("Queued");

  await said({ running: [], queued: [], recent: [job({ status: "failed", error: "No exercise" })], max: 8 });
  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  expect((await screen.findByRole("alert")).textContent).toBe("The queue is full");
  refused = false;
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  fireEvent.click(await screen.findByRole("button", { name: "Dismiss" }));
  await screen.findByText("nothing on its way");

  // Another job with the same number, from a server that counts again.
  await said({ running: [], queued: [], recent: [job({ status: "failed", queuedAt: "2026-12-22T10:00:00Z" })], max: 8 });
  await screen.findByText("Could not generate Design exercise");
});
