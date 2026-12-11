// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, test } from "vitest";
import { useAction } from "./useAction";

test("an action is pending until it ends, and a second run meanwhile does nothing", async () => {
  let calls = 0;
  let finish: () => void = () => {};
  const { result } = renderHook(() =>
    useAction(() => {
      calls += 1;
      return new Promise<void>((resolve) => (finish = resolve));
    }),
  );

  let first: Promise<unknown> = Promise.resolve();
  act(() => {
    first = result.current.run();
    void result.current.run();
  });
  expect(result.current.pending).toBe(true);
  expect(calls).toBe(1);

  await act(async () => {
    finish();
    await first;
  });
  expect(result.current.pending).toBe(false);
});
