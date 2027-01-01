// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, expect, test } from "vitest";
import type { BreakNotice } from "../../api/studyaidRest";
import { standInForLayers } from "../../common/browserLayers";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import { BreakNoticeSetting } from "./BreakNoticeSetting";

beforeAll(standInForLayers);
afterEach(cleanup);

test("the notice of a break's end has its hours and is turned off here, or by the notice itself (RF-34)", async () => {
  await i18n.changeLanguage("en");
  let kept: BreakNotice = { on: true, from: 7, to: 18 };
  const keep = (notice: BreakNotice) => emit("studyaid-break-notice", (kept = notice));
  mockIPC(
    (cmd, args) => {
      if (cmd === "studyaid_break_notice") return kept;
      if (cmd === "set_studyaid_break_notice") return keep((args as { notice: BreakNotice }).notice);
    },
    { shouldMockEvents: true },
  );
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <BreakNoticeSetting />
      </QueryClientProvider>
    </I18nextProvider>,
  );
  const from = await screen.findByRole("combobox", { name: "From" });
  expect(from.textContent).toContain("07:00");
  expect(screen.getByRole("combobox", { name: "To" }).textContent).toContain("18:00");
  fireEvent.click(from);
  fireEvent.click(screen.getByRole("option", { name: "22:00" }));
  await waitFor(() => expect(kept).toEqual({ on: true, from: 22, to: 18 }));
  await waitFor(() => expect(from.textContent).toContain("22:00"));

  // "Don't show again", in the notice.
  void keep({ ...kept, on: false });
  await waitFor(() => expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false"));
  expect(screen.queryByRole("combobox")).toBeNull();
  fireEvent.click(screen.getByRole("switch"));
  await waitFor(() => expect(kept).toEqual({ on: true, from: 22, to: 18 }));
});
