// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { useLasting } from "./lasting";

afterEach(cleanup);

test("what an editor holds outlasts its screen being hidden, and goes with it even if it was hidden", async () => {
  const dispose = vi.fn();
  const make = vi.fn(() => ({ dispose }));
  function Editor() {
    const [host, held] = useLasting(make);
    return <nexus-lasting ref={host}>{held && "live"}</nexus-lasting>;
  }
  const screen = (mode: "visible" | "hidden") => <Activity mode={mode}><Editor /></Activity>;
  const { container, rerender } = render(screen("visible"));
  for (const mode of ["hidden", "visible", "hidden"] as const) await act(async () => rerender(screen(mode)));
  expect(make).toHaveBeenCalledTimes(1);
  expect(dispose).not.toHaveBeenCalled();
  expect(container.textContent).toBe("live");

  await act(async () => rerender(<></>));
  expect(dispose).toHaveBeenCalledTimes(1);
});
