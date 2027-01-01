// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { expect, test, vi } from "vitest";
import en from "../../i18n/en/studyaid.json";
import i18n from "../i18n";
import { useWhatsNew } from "./useWhatsNew";
import { WhatsNew } from "./WhatsNew";

function News() {
  const { lines, close } = useWhatsNew();
  return <WhatsNew lines={lines} brought={false} onClose={close} />;
}

test("a version's news show until they are closed, and one without lines shows nothing", async () => {
  await i18n.changeLanguage("en");
  const asked = vi.fn();
  let version: string | null = "0.1.44";
  mockIPC((cmd) => {
    asked(cmd);
    if (cmd === "studyaid_close_whats_new") version = null;
    if (cmd === "studyaid_whats_new") return version;
  });
  const open = () => {
    cleanup();
    asked.mockClear();
    render(
      <I18nextProvider i18n={i18n}>
        <News />
      </I18nextProvider>,
    );
    return waitFor(() => expect(asked).toHaveBeenCalledWith("studyaid_whats_new"));
  };
  await open();
  const lines = (await screen.findAllByRole("listitem")).map((line) => line.textContent);
  expect(lines).toEqual(en.view.whatsNew.versions["0.1.44"]);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("list")).toBeNull();
  expect(asked).toHaveBeenCalledWith("studyaid_close_whats_new");

  for (version of [null, "0.1.42"]) {
    await open();
    await new Promise((resolve) => setTimeout(resolve));
    expect(screen.queryByRole("list")).toBeNull();
  }
});
