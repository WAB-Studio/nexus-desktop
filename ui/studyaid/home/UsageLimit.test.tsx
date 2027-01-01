// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { expect, test } from "vitest";
import i18n from "../i18n";
import { UsageLimit } from "./UsageLimit";
import { useUsageLimit } from "./useUsageLimit";

const Limit = () => <UsageLimit until={useUsageLimit()} />;

test("the home says until when the plan is at its limit, from the start and live, and nothing once work goes on", async () => {
  await i18n.changeLanguage("es");
  const inTwoDays = new Date();
  inTwoDays.setDate(inTwoDays.getDate() + 2);
  inTwoDays.setHours(17, 30, 0, 0);
  mockIPC((cmd) => (cmd === "studyaid_usage_limit" ? inTwoDays.getTime() : undefined), { shouldMockEvents: true });
  const { container } = render(
    <I18nextProvider i18n={i18n}>
      <Limit />
    </I18nextProvider>,
  );
  const day = inTwoDays.toLocaleString("es", { weekday: "long" });
  expect((await screen.findByRole("status")).textContent).toContain(`hasta el ${day} a las 17:30`);

  await act(() => emit("studyaid-usage-limit", null));
  expect(container.textContent).toBe("");
  await act(() => emit("studyaid-usage-limit", Date.now() + 1000));
  screen.getByRole("status");
  // Nobody says anything at the hour itself.
  await act(() => emit("studyaid-usage-limit", Date.now() - 1000));
  expect(container.textContent).toBe("");
});
