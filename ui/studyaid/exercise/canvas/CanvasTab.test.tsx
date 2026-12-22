// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { ExerciseDetail } from "studyaid-client/api";
import { queryClient } from "../../data/query";
import i18n from "../../i18n";
import { ExerciseContext, type DrawImage, type ExerciseScreen } from "../contracts";
import CanvasTab from "./CanvasTab";

const { picture } = vi.hoisted(() => ({ picture: vi.fn<(scene: string) => Promise<Blob | null>>() }));
vi.mock("../../../common/canvas/Canvas", () => ({ Canvas: ({ scene }: { scene: string }) => <pre>{scene}</pre>, canvasImage: picture }));

beforeAll(() => i18n.changeLanguage("en"));
afterEach(() => {
  cleanup();
  queryClient.clear();
});

/** The tab over a drawing's file; it answers the picture a turn takes. */
function openTab(content: string, active = true) {
  let draw: DrawImage | undefined;
  mockIPC((command) => (command === "studyaid_open_file" ? { content, version: "1" } : undefined));
  const detail = { exercise: { id: "queue" }, screen: { canvasPieces: "systems" } } as ExerciseDetail;
  const addImage = (image: DrawImage) => ((draw = image), () => (draw = undefined));
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <ExerciseContext value={{ detail, closed: false, addImage } as unknown as ExerciseScreen}>
          <CanvasTab active={active} />
        </ExerciseContext>
      </QueryClientProvider>
    </I18nextProvider>,
  );
  return () => act(() => draw!());
}

test("a drawing that can't be read is told, not drawn over, and a turn goes without it", async () => {
  picture.mockRejectedValue(new Error("unreadable"));
  const turn = openTab('{"elements":[');
  expect((await screen.findByRole("alert")).textContent).toContain("Could not load the canvas");
  expect(document.querySelector("pre")).toBeNull();
  expect(await turn()).toBeUndefined();
});

test("a turn takes the drawing's picture with its tab never opened; one too large stays, and the tab says so", async () => {
  picture.mockResolvedValue(new Blob(["png"]));
  const scene = '{"elements":[]}';
  expect(await openTab(scene, false)()).toEqual({ mediaType: "image/png", base64: "cG5n" });
  cleanup();
  picture.mockResolvedValue({ size: 6 * 1024 * 1024 } as Blob);
  const turn = openTab(scene);
  await screen.findByText(scene);
  expect(await turn()).toBeUndefined();
  screen.getByText(/larger than 5 MB/);
});
