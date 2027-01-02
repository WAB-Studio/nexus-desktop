// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { expect, test } from "vitest";
import { keys } from "../data/client";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import { UsageLimit } from "./UsageLimit";

test("the home says until when the plan is at its limit, from the start and live, and nothing once work goes on", async () => {
  await i18n.changeLanguage("es");
  const inTwoDays = new Date();
  inTwoDays.setDate(inTwoDays.getDate() + 2);
  inTwoDays.setHours(17, 30, 0, 0);
  let limitUntil: string | null = inTwoDays.toISOString();
  mockIPC((cmd) => (cmd === "studyaid_request" ? { limitUntil } : undefined));
  const { container } = render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <UsageLimit />
      </QueryClientProvider>
    </I18nextProvider>,
  );
  const day = inTwoDays.toLocaleString("es", { weekday: "long" });
  expect((await screen.findByRole("status")).textContent).toContain(`hasta el ${day} a las 17:30`);

  // The news say when it changes.
  const now = async (until: string | null) => {
    limitUntil = until;
    await act(() => queryClient.invalidateQueries({ queryKey: keys.status }));
  };
  await now(null);
  await waitFor(() => expect(container.textContent).toBe(""));
  await now(new Date(Date.now() + 1000).toISOString());
  await screen.findByRole("status");
  // Nobody says anything at the hour itself.
  await now(new Date(Date.now() - 1000).toISOString());
  await waitFor(() => expect(container.textContent).toBe(""));
});
