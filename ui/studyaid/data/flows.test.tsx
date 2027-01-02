// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { expect, test } from "vitest";
import { fakeFlows } from "../../testing/fakeFlows";
import i18n from "../i18n";
import { Unanswered } from "../Unanswered";
import { flowValue } from "./flows";
import { queryClient } from "./query";

interface Args {
  request: { path: string; body: unknown };
  onEvent: Channel<unknown>;
}

test("a start whose answer was lost is sent again as the same one, and a stream that breaks goes on from where it was", async () => {
  const starts: unknown[] = [];
  const asked: unknown[] = [];
  mockIPC((cmd, args) => {
    const { request, onEvent } = args as unknown as Args;
    if (cmd === "studyaid_request") {
      starts.push(request.body);
      if (starts.length === 1) throw { code: "unreachable" };
      return { id: "f1" };
    }
    if (cmd !== "studyaid_stream") return;
    asked.push([request.path, request.body]);
    const say = (event: string, data: object) => onEvent.onmessage({ kind: "event", event, data });
    if (asked.length === 2) return say("ended", { value: { word: "ship" } });
    say("said", { seq: 3, at: 0, event: "activity", data: {} });
    onEvent.onmessage({ kind: "failed", code: "unreachable" });
  });
  expect(await flowValue("lookup", { text: "ship", track: "en" })).toEqual({ word: "ship" });
  expect(starts).toHaveLength(2);
  expect(starts[1]).toEqual(starts[0]);
  expect(asked).toEqual([0, 3].map((after) => ["/api/flows/f1/events", { after }]));
});

test("what waits for a computer that does not answer says so, and can be stopped", async () => {
  await i18n.changeLanguage("en");
  const flows = fakeFlows({ id: "a", flow: "tutor-turn" }, { id: "b", flow: "submission", unanswered: true });
  const asked: string[] = [];
  mockIPC((cmd, args) => {
    asked.push((args as unknown as Args).request?.path);
    return flows.answer(cmd, args) ?? null;
  });
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <Unanswered />
      </QueryClientProvider>
    </I18nextProvider>,
  );
  expect((await screen.findByRole("status")).textContent).toContain("Nexus on your computer isn't answering.");
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  await waitFor(() => expect(asked).toContain("/api/flows/b/cancel"));
  expect(asked).not.toContain("/api/flows/a/cancel");
});
