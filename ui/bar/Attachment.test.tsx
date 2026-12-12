// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BarReply } from "../api/interpret";
import i18n from "../i18n";
import { Bar } from "./Bar";

vi.mock("../api/bar", () => ({
  hideBar: vi.fn(),
  fitBarTo: () => () => {},
  onPhrase: () => Promise.resolve(() => {}),
  onBarBlur: () => Promise.resolve(() => {}),
  onBarShown: () => Promise.resolve(() => {}),
  openMainWindow: () => Promise.resolve(),
  barFocusLeftNexus: () => Promise.resolve(true),
  logBarKept: () => Promise.resolve(),
  reportBarState: () => {},
}));

// jsdom has no createImageBitmap: a small picture, under the limits, is sent as it is.
beforeEach(() => vi.stubGlobal("createImageBitmap", async () => ({ width: 40, height: 30, close: () => {} })));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// "fake" in base64 is "ZmFrZQ==".
const receipt = () => new File(["fake"], "receipt.png", { type: "image/png" });
const input = () => screen.getByRole("textbox", { name: i18n.t("bar.input") });
const thumb = () => screen.findByRole("img", { name: i18n.t("common.attachment.alt") });

test("RF-49: a pasted or dropped receipt shows as a thumbnail; ✕ removes it", async () => {
  mockIPC(() => {}, { shouldMockEvents: true });
  render(<Bar />);

  fireEvent.paste(input(), { clipboardData: { files: [receipt()] } });
  await thumb();
  fireEvent.click(screen.getByRole("button", { name: i18n.t("common.attachment.remove") }));
  expect(screen.queryByRole("img", { name: i18n.t("common.attachment.alt") })).toBeNull();

  fireEvent.drop(input(), { dataTransfer: { files: [receipt()] } });
  await thumb();
});

test("RF-49: Enter sends the receipt even without text; it stays after a failure and goes when a card arrives", async () => {
  const interpreted: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== "interpret") return;
    const { onText: _, ...phrase } = args as Record<string, unknown>;
    interpreted.push(phrase);
    if (interpreted.length === 1) return Promise.reject({ code: "unavailable", detail: "down" });
    return { kind: "answer", text: "ok", sources: [] } satisfies BarReply;
  }, { shouldMockEvents: true });
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  render(<Bar />);

  fireEvent.paste(input(), { clipboardData: { files: [receipt()] } });
  await thumb();
  fireEvent.keyDown(input(), { key: "Enter" });
  await screen.findByText(i18n.t("bar.down.unavailable"));
  await thumb();

  fireEvent.change(input(), { target: { value: "paid with the Visa" } });
  fireEvent.keyDown(input(), { key: "Enter" });
  await screen.findByText("ok");
  const image = { mediaType: "image/png", data: "ZmFrZQ==" };
  expect(interpreted).toEqual([
    { text: "", previous: null, current: null, module: null, asSecret: false, image, pasted: null },
    { text: "paid with the Visa", previous: null, current: null, module: null, asSecret: false, image, pasted: null },
  ]);
  await waitFor(() => expect(screen.queryByRole("img", { name: i18n.t("common.attachment.alt") })).toBeNull());
});

test("RF-49: a format Claude doesn't read is redrawn as a PNG before it is sent", async () => {
  const interpreted: { image: unknown }[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== "interpret") return;
    interpreted.push(args as { image: unknown });
    return { kind: "answer", text: "ok", sources: [] } satisfies BarReply;
  }, { shouldMockEvents: true });
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      constructor(readonly width: number, readonly height: number) {}
      getContext = () => ({ drawImage: () => {} });
      convertToBlob = async ({ type }: { type: string }) => new Blob(["png"], { type });
    },
  );
  render(<Bar />);

  fireEvent.paste(input(), { clipboardData: { files: [new File(["gif"], "notes.gif", { type: "image/gif" })] } });
  await thumb();
  fireEvent.keyDown(input(), { key: "Enter" });
  await screen.findByText("ok");
  // "png" in base64.
  expect(interpreted[0].image).toEqual({ mediaType: "image/png", data: "cG5n" });
});

test("RF-49: a long pasted text becomes a tile, not the phrase, goes in full with it and stays after a failure", async () => {
  const interpreted: { text: string; pasted: unknown }[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== "interpret") return;
    interpreted.push(args as { text: string; pasted: unknown });
    if (interpreted.length === 1) return Promise.reject({ code: "unavailable", detail: "timeout" });
    return { kind: "answer", text: "ok", sources: [] } satisfies BarReply;
  }, { shouldMockEvents: true });
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  render(<Bar />);

  const summary = `${"First paragraph of the summary. ".repeat(20)}\n\n${"Second one. ".repeat(400)}`;
  fireEvent.paste(input(), { clipboardData: { files: [], getData: () => summary } });
  await screen.findByText(i18n.t("common.attachment.text"));
  expect(input()).toHaveProperty("value", "");

  fireEvent.change(input(), { target: { value: "save this in Nodex" } });
  fireEvent.keyDown(input(), { key: "Enter" });
  await screen.findByText(i18n.t("bar.down.unavailable"));
  expect(input()).toHaveProperty("value", "save this in Nodex");
  screen.getByText(i18n.t("common.attachment.text"));

  fireEvent.keyDown(input(), { key: "Enter" });
  await screen.findByText("ok");
  const sent = { text: "save this in Nodex", pasted: summary };
  expect(interpreted).toMatchObject([sent, sent]);
});
