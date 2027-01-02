// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, expect, test } from "vitest";
import { standInForLayers } from "../../common/browserLayers";
import { kept, keep } from "../../common/kept";
import { queryClient } from "../data/query";
import i18n from "../i18n";
import { YourData } from "./YourData";

beforeAll(standInForLayers);
afterEach(() => {
  cleanup();
  queryClient.clear();
});

test("a student's data is deleted only once they write what the server asks, and nothing of it stays in the page (RF-34)", async () => {
  await i18n.changeLanguage("en");
  const deleted: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "studyaid_request") return { name: "Ana", zone: "UTC", confirm: "Ana", since: "2026-12-01" };
    if (cmd === "studyaid_delete_data") return void deleted.push(args);
  });
  keep("studyaid.profile", "who I am");
  localStorage.setItem("studyaid.tabs.loops", "{}");
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <YourData />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  const dialog = within(screen.getByRole("dialog"));
  const box = await dialog.findByRole("textbox");
  const button = dialog.getByRole<HTMLButtonElement>("button", { name: "Delete everything" });
  for (const wrong of ["", "ana", "Ana B"]) {
    fireEvent.change(box, { target: { value: wrong } });
    expect(button.disabled).toBe(true);
    fireEvent.submit(box);
  }
  fireEvent.change(box, { target: { value: " Ana " } });
  expect(button.disabled).toBe(false);
  fireEvent.submit(box);
  await waitFor(() => expect(kept("studyaid.profile")).toBeNull());
  expect(deleted).toEqual([{ confirm: " Ana " }]);
  expect(localStorage.getItem("studyaid.tabs.loops")).toBeNull();
});
